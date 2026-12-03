import { clsx, type ClassValue } from "clsx";

/** Join class names (clsx). Shared by the Paperbid UI kit. */
export const cn = (...v: ClassValue[]) => clsx(v);
