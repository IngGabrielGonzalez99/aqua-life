/** Fallos esperables (sin dinero, sin espacio) se devuelven; las excepciones quedan para errores de programación. */
export type Result<T, E extends string> = { readonly ok: true; readonly value: T } | { readonly ok: false; readonly error: E };

export const ok = <T>(value: T): { readonly ok: true; readonly value: T } => ({ ok: true, value });
export const fail = <E extends string>(error: E): { readonly ok: false; readonly error: E } => ({ ok: false, error });
