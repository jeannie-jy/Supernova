import { serviceIdentitySchema } from "@supernova/shared";

const identity = serviceIdentitySchema.parse({
  platform: "Supernova",
  service: "worker",
});

console.log(JSON.stringify(identity));
