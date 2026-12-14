import { describe, expect, it } from "vitest";
import { serviceIdentitySchema } from "../src/index";

describe("service identity", () => {
  it.each(["web", "worker"])("accepts the %s service", (service) => {
    const identity = { platform: "Supernova", service };
    expect(serviceIdentitySchema.parse(identity)).toEqual(identity);
  });

  it("rejects an unrecognized service", () => {
    expect(
      serviceIdentitySchema.safeParse({ platform: "Supernova", service: "api" }).success,
    ).toBe(false);
  });
});
