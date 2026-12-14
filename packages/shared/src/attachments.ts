const documentLimit = 10 * 1024 * 1024;
export const attachmentFormats = {
  txt: { mediaType: "text/plain", maxBytes: documentLimit },
  md: { mediaType: "text/markdown", maxBytes: documentLimit },
  pdf: { mediaType: "application/pdf", maxBytes: documentLimit },
  png: { mediaType: "image/png", maxBytes: documentLimit },
  jpg: { mediaType: "image/jpeg", maxBytes: documentLimit },
  jpeg: { mediaType: "image/jpeg", maxBytes: documentLimit },
  webp: { mediaType: "image/webp", maxBytes: documentLimit },
  mp4: { mediaType: "video/mp4", maxBytes: 30 * 1024 * 1024 },
} as const;

export function attachmentFormat(filename: string) {
  const extension = filename.match(/\.([a-z0-9]+)$/i)?.[1]?.toLowerCase();
  if (extension && Object.hasOwn(attachmentFormats, extension)) {
    return attachmentFormats[extension as keyof typeof attachmentFormats];
  }
  return undefined;
}
