import { serviceIdentitySchema } from "@supernova/shared";

const identity = serviceIdentitySchema.parse({
  platform: "Supernova",
  service: "web",
});

export default function Home() {
  return (
    <main>
      <h1>{identity.platform}</h1>
    </main>
  );
}
