// SPDX-License-Identifier: Apache-2.0
// SSR/build-only contract adapter for CharacterNpcStage.astro and character app pages.
// Provenance: verbatim mirror of @colorado-startups/character-kit/game/character-npc
// and character-npc.schema.json at Colorado-Startups/character-kit@e36bd6ac5c3b7f549c252ac43bc52fdeb212f427.
// Swap the import specifier below to "@colorado-startups/character-kit/game/character-npc"
// once v1.10.0 is published on npm (currently blocked by unpublished transitive dep
// @colorado-startups/cloudflare-free-tier-guard).
// Zero Three.js, zero Zod; never import from up-front client scripts.

import {
  CHARACTER_NPC_BOUNDS,
  CHARACTER_NPC_DEFAULTS,
  CHARACTER_NPC_SCHEMA_ID,
  CHARACTER_NPC_SCHEMA_VERSION,
  CORE_NPC_PROP_IDS,
  CREATIVE_NPC_PROP_IDS,
  DEFAULT_NPC_MOVEMENT,
  NPC_MOVEMENT_MODES,
  NPC_PROP_IDS,
  createCharacterNpc,
  createCharacterNpcCatalog,
  isNpcMovementMode,
  isNpcPropId,
  validateCharacterNpc,
  validateCharacterNpcList,
  type CharacterNpcCatalog,
  type CharacterNpcInput,
  type CoreNpcPropId,
  type NpcClipRef,
  type NpcMovementMode,
  type NpcMovementsMap,
  type NpcPropId,
  type ValidatedCharacterNpc,
} from "../../lib/colympus/character-npc/character-npc";

export {
  CHARACTER_NPC_BOUNDS,
  CHARACTER_NPC_DEFAULTS,
  CHARACTER_NPC_SCHEMA_ID,
  CHARACTER_NPC_SCHEMA_VERSION,
  CORE_NPC_PROP_IDS,
  CREATIVE_NPC_PROP_IDS,
  DEFAULT_NPC_MOVEMENT,
  NPC_MOVEMENT_MODES,
  NPC_PROP_IDS,
  createCharacterNpc,
  createCharacterNpcCatalog,
  isNpcMovementMode,
  isNpcPropId,
  validateCharacterNpc,
  validateCharacterNpcList,
  type CharacterNpcCatalog,
  type CharacterNpcInput,
  type CoreNpcPropId,
  type NpcClipRef,
  type NpcMovementMode,
  type NpcMovementsMap,
  type NpcPropId,
  type ValidatedCharacterNpc,
};

export interface CharacterNpcStageValidationInput {
  slug: string;
  name: string;
  modelUrl: string;
  posterSrc: string;
  prop?: NpcPropId;
  baseYaw?: number;
  cameraY?: number;
  cameraZ?: number;
  defaultMovement?: NpcMovementMode;
  movements?: NpcMovementsMap;
  questTitle: string;
  questTask: string;
  questWhy: string;
  questReward: string;
  disclosure?: string;
  questDialogue?: string;
  hasQuestBodySlot?: boolean;
}

function resolveSlottedField(
  raw: string,
  hasQuestBodySlot: boolean,
  slotFallback: string,
): string {
  if (hasQuestBodySlot && raw === "") {
    return slotFallback;
  }
  return raw;
}

/**
 * Validates CharacterNpcStage.astro props against colorado-startups.character-npc/v1.
 * Throws TypeError on any schema violation so Astro SSR/builds fail closed.
 *
 * Callers that provide a custom `<slot name="quest-body">` may pass "" for the
 * unused default questTask/questWhy/questReward props; non-empty values are
 * still validated verbatim, and callers without that slot must pass valid
 * non-empty strings.
 */
export function validateCharacterNpcStageProps(
  input: CharacterNpcStageValidationInput,
): ValidatedCharacterNpc {
  const hasSlot = Boolean(input.hasQuestBodySlot);
  const slotFallback = input.questDialogue?.trim() || input.questTitle.trim();
  const slotRewardFallback = [...slotFallback].slice(0, 160).join("");
  const payload: CharacterNpcInput = {
    schema: CHARACTER_NPC_SCHEMA_ID,
    version: CHARACTER_NPC_SCHEMA_VERSION,
    slug: input.slug,
    modelUrl: input.modelUrl,
    posterSrc: input.posterSrc,
    ...(input.prop !== undefined ? { prop: input.prop } : {}),
    ...(input.baseYaw !== undefined ? { baseYaw: input.baseYaw } : {}),
    ...(input.cameraY !== undefined ? { cameraY: input.cameraY } : {}),
    ...(input.cameraZ !== undefined ? { cameraZ: input.cameraZ } : {}),
    ...(input.defaultMovement !== undefined ? { defaultMovement: input.defaultMovement } : {}),
    ...(input.movements !== undefined ? { movements: input.movements } : {}),
    questTitle: input.questTitle,
    questTask: resolveSlottedField(input.questTask, hasSlot, slotFallback),
    questWhy: resolveSlottedField(input.questWhy, hasSlot, slotFallback),
    questReward: resolveSlottedField(input.questReward, hasSlot, slotRewardFallback),
    disclosure: input.disclosure ?? `${input.name} is a Hero Agent.`,
  };
  return createCharacterNpc(payload);
}
