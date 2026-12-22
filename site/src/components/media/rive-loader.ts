// Client-side lazy loader for RiveCanvas.astro.
// Keeps @rive-app/canvas and its WASM completely out of the up-front JS bundle,
// honors prefers-reduced-motion without loading runtime bytes, and pins the WASM
// loader to the self-hosted asset so strict CSP connect-src 'self' holds.

export interface RiveViewModelInstanceLike {
  trigger?(path: string): { trigger(): void } | null;
  boolean?(path: string): { value: boolean } | null;
}

export interface RiveInstanceLike {
  resizeDrawingSurfaceToCanvas(): void;
  play(): void;
  pause(): void;
  cleanup?(): void;
  viewModelInstance?: RiveViewModelInstanceLike | null;
}

export interface RiveRuntimeBundle<TLayout = any> {
  Rive: new (params: {
    src: string;
    canvas: HTMLCanvasElement;
    artboard?: string;
    stateMachines?: string;
    autoplay?: boolean;
    autoBind?: boolean;
    layout?: TLayout;
    onLoad?: () => void;
    onLoadError?: () => void;
  }) => RiveInstanceLike;
  Layout: new (params: { fit: any }) => TLayout;
  Fit: {
    Contain: string;
    Cover: string;
  };
  RuntimeLoader: {
    setWasmUrl(url: string): void;
    setWasmFallbackUrl(url: string | null): void;
    setWasmThreadsUrl(url: string | null): void;
  };
  wasmUrl: string;
}

export interface ObserverLike {
  observe(target: Element): void;
  unobserve(target: Element): void;
  disconnect(): void;
}

export interface RiveLoaderDeps {
  matchMedia: (query: string) => { matches: boolean };
  createObserver: (
    callback: (entries: Array<{ target: Element; isIntersecting: boolean }>) => void,
    options: IntersectionObserverInit,
  ) => ObserverLike;
  loadRuntime: () => Promise<RiveRuntimeBundle>;
}

const OBSERVER_OPTIONS: IntersectionObserverInit = {
  rootMargin: "200px 0px",
  threshold: 0.01,
};

let sharedRuntimePromise: Promise<RiveRuntimeBundle> | null = null;
const instancesByContainer = new WeakMap<Element, RiveInstanceLike>();

/** Fires a bound ViewModel trigger on an initialized Rive canvas container. */
export function fireRiveTrigger(container: Element | null | undefined, name: string): boolean {
  if (!container) return false;
  const instance = instancesByContainer.get(container);
  if (!instance?.viewModelInstance?.trigger) return false;
  try {
    const prop = instance.viewModelInstance.trigger(name);
    if (!prop || typeof prop.trigger !== "function") return false;
    prop.trigger();
    return true;
  } catch {
    return false;
  }
}

/** Sets a bound ViewModel boolean on an initialized Rive canvas container. */
export function setRiveBoolean(container: Element | null | undefined, name: string, value: boolean): boolean {
  if (!container) return false;
  const instance = instancesByContainer.get(container);
  if (!instance?.viewModelInstance?.boolean) return false;
  try {
    const prop = instance.viewModelInstance.boolean(name);
    if (!prop) return false;
    prop.value = value;
    return true;
  } catch {
    return false;
  }
}

async function defaultLoadRuntime(): Promise<RiveRuntimeBundle> {
  if (!sharedRuntimePromise) {
    const promise = Promise.all([
      import("@rive-app/canvas"),
      import("@rive-app/canvas/rive.wasm?url"),
    ])
      .then(([mod, wasmMod]): RiveRuntimeBundle => {
        const wasmUrl = typeof wasmMod === "string" ? wasmMod : wasmMod.default;
        return {
          Rive: mod.Rive,
          Layout: mod.Layout,
          Fit: mod.Fit,
          RuntimeLoader: mod.RuntimeLoader,
          wasmUrl,
        };
      })
      .catch((err) => {
        sharedRuntimePromise = null;
        throw err;
      });
    sharedRuntimePromise = promise;
    return promise;
  }
  return sharedRuntimePromise;
}

/** Returns true when motion is allowed and Rive scenes may animate. */
export function shouldAnimateRive(
  matchMediaFn: (query: string) => { matches: boolean } = (q) => window.matchMedia(q),
): boolean {
  return !matchMediaFn("(prefers-reduced-motion: reduce)").matches;
}

/** Lazily loads and plays [data-rive-canvas] elements inside root on intersection. */
export function initRiveCanvases(
  root: ParentNode = document,
  deps: Partial<RiveLoaderDeps> = {},
): () => void {
  const mm = deps.matchMedia ?? ((q: string) => window.matchMedia(q));
  if (!shouldAnimateRive(mm)) return () => undefined;

  const containers = [...root.querySelectorAll<HTMLElement>("[data-rive-canvas]")].filter(
    (el) => el.dataset.riveInit !== "true",
  );
  if (containers.length === 0) return () => undefined;

  const createObserver =
    deps.createObserver ??
    (typeof IntersectionObserver === "function"
      ? (cb: IntersectionObserverCallback, opts: IntersectionObserverInit) => new IntersectionObserver(cb, opts)
      : undefined);
  if (!createObserver) return () => undefined;

  const loadRuntime = deps.loadRuntime ?? defaultLoadRuntime;
  let runtimePromise: Promise<RiveRuntimeBundle> | null = null;
  let disposed = false;

  const ensureRuntime = () => {
    if (!runtimePromise) {
      runtimePromise = loadRuntime()
        .then((bundle) => {
          // Pin WASM strictly to the self-hosted URL; never fall back to CDNs.
          bundle.RuntimeLoader.setWasmUrl(bundle.wasmUrl);
          bundle.RuntimeLoader.setWasmFallbackUrl(null);
          bundle.RuntimeLoader.setWasmThreadsUrl(null);
          return bundle;
        })
        .catch((err) => {
          runtimePromise = null;
          throw err;
        });
    }
    return runtimePromise;
  };

  interface EntryState {
    canvas: HTMLCanvasElement;
    loading: boolean;
    intersecting: boolean;
    instance?: RiveInstanceLike;
  }

  const states = new Map<Element, EntryState>();

  const startContainer = async (container: HTMLElement, state: EntryState) => {
    state.loading = true;
    const src = container.dataset.riveSrc;
    if (!src) {
      container.dataset.riveError = "true";
      return;
    }

    try {
      const bundle = await ensureRuntime();
      if (disposed) return;

      const fit = container.dataset.riveFit === "cover" ? bundle.Fit.Cover : bundle.Fit.Contain;
      let loadedSync = false;
      let instance: RiveInstanceLike | undefined;

      instance = new bundle.Rive({
        src,
        canvas: state.canvas,
        artboard: container.dataset.riveArtboard || undefined,
        stateMachines: container.dataset.riveStateMachine || undefined,
        autoplay: true,
        autoBind: true,
        layout: new bundle.Layout({ fit }),
        onLoad: () => {
          if (disposed) return;
          if (instance) {
            instance.resizeDrawingSurfaceToCanvas();
            instancesByContainer.set(container, instance);
          } else {
            loadedSync = true;
          }
          delete container.dataset.riveError;
          container.dataset.riveReady = "true";
          if (!state.intersecting && instance) instance.pause();
        },
        onLoadError: () => {
          if (disposed) return;
          instancesByContainer.delete(container);
          delete container.dataset.riveReady;
          container.dataset.riveError = "true";
        },
      });

      state.instance = instance;
      if (loadedSync) {
        instancesByContainer.set(container, instance);
        instance.resizeDrawingSurfaceToCanvas();
        if (!state.intersecting) instance.pause();
      } else if (container.dataset.riveReady === "true") {
        instancesByContainer.set(container, instance);
      }
    } catch {
      state.loading = false;
      instancesByContainer.delete(container);
      if (!disposed) {
        delete container.dataset.riveReady;
        container.dataset.riveError = "true";
      }
    }
  };

  const observer = createObserver((entries) => {
    for (const entry of entries) {
      const container = entry.target as HTMLElement;
      const state = states.get(container);
      if (!state) continue;
      state.intersecting = entry.isIntersecting;

      if (entry.isIntersecting) {
        if (state.instance) {
          state.instance.play();
        } else if (!state.loading) {
          void startContainer(container, state);
        }
      } else if (state.instance) {
        state.instance.pause();
      }
    }
  }, OBSERVER_OPTIONS);

  for (const container of containers) {
    const canvas = container.querySelector<HTMLCanvasElement>("canvas");
    if (!canvas) continue;
    container.dataset.riveInit = "true";
    states.set(container, { canvas, loading: false, intersecting: false });
    observer.observe(container);
  }

  return () => {
    disposed = true;
    observer.disconnect();
    for (const [container, state] of states.entries()) {
      instancesByContainer.delete(container);
      state.instance?.cleanup?.();
    }
    states.clear();
  };
}

/** Auto-initializes all Rive canvases on the current page. */
export function autoInitRive(): void {
  if (typeof document === "undefined") return;
  initRiveCanvases(document);
}
