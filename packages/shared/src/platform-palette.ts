import { z } from "zod";

export const platformPaletteSchema = z.enum(["forest", "ice", "desert", "space"]);
