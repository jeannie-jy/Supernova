export type CustomGameHost = {
  readonly parent: HTMLElement;
  readonly asset: (id: string) => string;
  readonly ready: () => void;
  readonly end: (result: "won" | "lost") => void;
  readonly score: (value: number) => void;
};

export type CustomGame = (host: CustomGameHost) => void;

// The host creates a fresh frame when the player restarts the game.
export function customGameEntry(game: CustomGame) {
  return (parent: HTMLElement, assets: Readonly<Record<string, string>>, callbacks: Omit<CustomGameHost, "parent" | "asset">) => {
    game(Object.freeze({
      parent,
      asset(id: string) {
        if (!Object.hasOwn(assets, id)) throw new Error("Game asset unavailable.");
        return assets[id];
      },
      ready: callbacks.ready,
      end: callbacks.end,
      score: callbacks.score,
    }));
  };
}
