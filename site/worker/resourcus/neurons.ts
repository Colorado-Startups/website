// Conservative Workers AI Neuron estimator for pre-flight budget reservations.
// Rates per 1M tokens come from developers.cloudflare.com/workers-ai/platform/pricing/
// (checked 2026-12-20). Reserving the ceiling BEFORE each call keeps daily usage
// strictly below Cloudflare's 10,000 Neurons/day free allocation on Workers Paid.

import type { ChatMessage } from "./deps";
import { GUARD_MAX_TOKENS, GUARD_MODEL } from "./guard";
import { MAX_OUTPUT_TOKENS } from "./model";

export interface ModelNeuronRate {
  inputPerMillion: number;
  outputPerMillion: number;
  // Overhead tokens added by the model's internal chat/rubric template.
  templateTokens: number;
}

export const MODEL_NEURON_RATES: Readonly<Record<string, ModelNeuronRate>> = {
  // Llama Guard 3 wraps user input inside its S1-S14 hazard policy prompt.
  "@cf/meta/llama-guard-3-8b": {
    inputPerMillion: 44_003,
    outputPerMillion: 2_730,
    templateTokens: 1_200,
  },
  "@cf/qwen/qwen3-30b-a3b-fp8": {
    inputPerMillion: 4_625,
    outputPerMillion: 30_475,
    templateTokens: 64,
  },
  "@cf/zai-org/glm-4.7-flash": {
    inputPerMillion: 5_500,
    outputPerMillion: 36_400,
    templateTokens: 64,
  },
  "@cf/openai/gpt-oss-20b": {
    inputPerMillion: 18_182,
    outputPerMillion: 27_273,
    templateTokens: 64,
  },
};

// Fail-closed rate for any model id not listed above.
export const DEFAULT_NEURON_RATE: ModelNeuronRate = {
  inputPerMillion: 50_000,
  outputPerMillion: 50_000,
  templateTokens: 1_200,
};

const UTF8 = new TextEncoder();

// Conservative upper bound for byte-level BPE tokenizers (1 token per UTF-8 byte)
// so multi-byte CJK, emoji, or dense punctuation cannot under-reserve Neurons.
export function estimateTokens(text: string): number {
  return UTF8.encode(text).length;
}

export function neuronRateFor(model: string): ModelNeuronRate {
  return Object.hasOwn(MODEL_NEURON_RATES, model) ? MODEL_NEURON_RATES[model]! : DEFAULT_NEURON_RATE;
}

// Conservative ceiling of Neurons a single Workers AI call can spend.
export function estimateNeurons(model: string, inputTexts: readonly string[], maxOutputTokens: number): number {
  const rate = neuronRateFor(model);
  const inputTokens =
    inputTexts.reduce((sum, text) => sum + estimateTokens(text), 0) + rate.templateTokens;
  const outputTokens = Math.max(0, maxOutputTokens);
  const neurons = (inputTokens * rate.inputPerMillion + outputTokens * rate.outputPerMillion) / 1_000_000;
  return Math.max(1, Math.ceil(neurons));
}

export function estimateGuardNeurons(text: string): number {
  return estimateNeurons(GUARD_MODEL, [text], GUARD_MAX_TOKENS);
}

export function estimateGenerationNeurons(model: string, messages: readonly ChatMessage[]): number {
  return estimateNeurons(
    model,
    messages.map((m) => m.content),
    MAX_OUTPUT_TOKENS,
  );
}
