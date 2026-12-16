import { randomUUID } from "node:crypto";
import Green = require("@alicloud/green20220302");
import OSS from "ali-oss";
import type { Pool } from "pg";
import type { ReviewDecision } from "./generation-workflow.js";
import type { InputModerator } from "./input-review.js";
import { modelContext, reserveModelCall } from "./model-budget.js";

const region = "cn-beijing";
const textService = "comment_detection_pro";
const imageService = "baselineCheck";
const imageData = /^data:image\/(png|jpeg|webp|gif);base64,([a-z0-9+/=]+)$/i;

export function greenModerator(pool: Pool, accessKeyId: string, accessKeySecret: string): InputModerator {
  const client = new Green.default({
    accessKeyId, accessKeySecret, endpoint: `green-cip.${region}.aliyuncs.com`,
    regionId: region, protocol: "HTTPS", connectTimeout: 5000, readTimeout: 15000,
  } as ConstructorParameters<typeof Green.default>[0]);

  async function recordModeration(
    service: string, invoke: () => Promise<{ code?: number; requestId?: string; data?: { riskLevel?: string } } | undefined>,
  ): Promise<ReviewDecision> {
    const record = modelContext.getStore()
      ? await reserveModelCall(pool, "moderation", `green/${service}`, null, "CNY")
      : undefined;
    const body = await invoke().catch(() => {
      throw new Error("Alibaba Cloud moderation request failed.");
    });
    await record?.({ ok: body?.code === 200, requestId: body?.requestId, usage: body?.code === 200 ? { requests: 1 } : undefined });
    if (body?.code !== 200) throw new Error(`Alibaba Cloud moderation returned code ${body?.code ?? "unknown"}.`);
    const risk = body.data?.riskLevel;
    if (risk === "high") return "rejected";
    if (risk === "none") return "allowed";
    if (risk === "low" || risk === "medium") return "needs_review";
    throw new Error("Input moderation returned an unknown risk level.");
  }

  async function moderateImage(value: string, signal?: AbortSignal) {
    const image = imageData.exec(value);
    if (!image) throw new Error("Input moderation received an invalid image.");

    return recordModeration(imageService, async () => {
      const token = (await client.describeUploadToken()).body;
      const data = token?.data;
      const { accessKeyId, accessKeySecret, securityToken, bucketName, fileNamePrefix, ossInternetEndPoint } = data ?? {};
      const expectedEndpoint = `https://oss-${region}.aliyuncs.com`;
      if (token?.code !== 200 || !accessKeyId || !accessKeySecret || !securityToken ||
        !bucketName || !fileNamePrefix || ossInternetEndPoint !== expectedEndpoint) {
        throw new Error("Invalid Alibaba Cloud moderation upload token.");
      }
      const options = {
        region: `oss-${region}`, endpoint: expectedEndpoint, bucket: bucketName, accessKeyId, accessKeySecret,
        stsToken: securityToken, secure: true, authorizationV4: true, timeout: 15000,
      };
      const oss = new OSS(options);
      const object = fileNamePrefix + randomUUID() + "." + image[1];
      signal?.throwIfAborted();
      await oss.put(object, Buffer.from(image[2], "base64"));
      signal?.throwIfAborted();
      return (await client.imageModeration(new Green.ImageModerationRequest({
        service: imageService,
        serviceParameters: JSON.stringify({ ossBucketName: bucketName, ossObjectName: object }),
      }))).body;
    });
  }

  return async (input, signal) => {
    let decision: ReviewDecision = "allowed";
    for (const item of input) {
      signal?.throwIfAborted();
      if (item.type === "text") {
        for (const content of item.text.match(/[\s\S]{1,500}/gu) ?? []) {
          signal?.throwIfAborted();
          const review = await recordModeration(textService, async () => (
            await client.textModerationPlus(new Green.TextModerationPlusRequest({
              service: textService, serviceParameters: JSON.stringify({ content }),
            }))
          ).body);
          if (review === "rejected") return review;
          if (review === "needs_review") decision = review;
        }
      } else {
        const review = await moderateImage(item.image_url.url, signal);
        if (review === "rejected") return review;
        if (review === "needs_review") decision = review;
      }
    }
    return decision;
  };
}
