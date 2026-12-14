import type { GenerationErrorCode } from "@supernova/shared";

export class GenerationFailure extends Error {
  constructor(readonly code: GenerationErrorCode) {
    super(code);
  }
}
