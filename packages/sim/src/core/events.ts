export interface EventBus<Events extends object> {
  on<K extends keyof Events>(type: K, handler: (payload: Events[K]) => void): () => void;
  emit<K extends keyof Events>(type: K, payload: Events[K]): void;
  /** Entrega los eventos en cola. Se llama una vez al final de cada paso de simulación. */
  flush(): void;
}

/** Bus con cola: ningún sistema ve cambios de otro a mitad de un paso. */
export function createEventBus<Events extends object>(): EventBus<Events> {
  const handlers = new Map<keyof Events, Set<(payload: never) => void>>();
  let queue: (() => void)[] = [];
  return {
    on(type, handler) {
      const set = handlers.get(type) ?? new Set();
      handlers.set(type, set);
      set.add(handler);
      return () => set.delete(handler);
    },
    emit(type, payload) {
      queue.push(() => handlers.get(type)?.forEach((handler) => handler(payload as never)));
    },
    flush() {
      const pending = queue;
      queue = [];
      for (const deliver of pending) deliver();
    },
  };
}
