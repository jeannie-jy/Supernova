import Phaser from "phaser";
import type { GameRules } from "@supernova/shared";
import { PlatformScene } from "./platform-scene";

export type RuntimeCallbacks = {
  ready?: () => void;
  score?: (score: number) => void;
  end?: (result: "won" | "lost") => void;
};

type TopDownRules = Extract<GameRules, { mode: "top-down" }>;

export function mountGame(
  parent: HTMLElement,
  rules: GameRules,
  assets: Readonly<Record<string, string>>,
  callbacks: RuntimeCallbacks = {},
) {
  const scene = rules.mode === "platformer"
    ? new PlatformScene(rules, assets, callbacks)
    : new TopDownScene(rules, assets, callbacks);

  return new Phaser.Game({
    type: Phaser.CANVAS,
    parent,
    width: rules.mode === "platformer" ? Math.min(480, rules.world.width) : rules.world.width,
    height: rules.mode === "platformer" ? Math.min(270, rules.world.height) : rules.world.height,
    ...(rules.mode === "platformer" && {
      pixelArt: true,
      scale: { mode: Phaser.Scale.FIT, autoCenter: Phaser.Scale.CENTER_BOTH },
    }),
    backgroundColor: "#17243a",
    physics: {
      default: "arcade",
      arcade: { gravity: { x: 0, y: rules.mode === "platformer" ? rules.gravity : 0 } },
    },
    scene,
  });
}

class TopDownScene extends Phaser.Scene {
  private player!: Phaser.Physics.Arcade.Image;
  private arrows!: Phaser.Types.Input.Keyboard.CursorKeys;
  private score = 0;
  private ended = false;

  constructor(
    private readonly rules: TopDownRules,
    private readonly assets: Readonly<Record<string, string>>,
    private readonly callbacks: RuntimeCallbacks,
  ) {
    super("top-down");
  }

  preload() {
    for (const [id, url] of Object.entries(this.assets)) this.load.image(id, url);
  }

  create() {
    this.arrows = this.input.keyboard!.createCursorKeys();
    if (this.rules.backgroundAssetId) {
      this.add.image(0, 0, this.rules.backgroundAssetId).setOrigin(0)
        .setDisplaySize(this.rules.world.width, this.rules.world.height);
    }

    this.makeTexture("default-player", 0x56e4cc);
    this.makeTexture("default-coin", 0xffcb53);
    this.makeTexture("default-hazard", 0xff5972);
    const { player, collectibles, hazards, win, timeLimitSeconds } = this.rules;
    this.player = this.physics.add.image(player.x, player.y, player.assetId ?? "default-player")
      .setDisplaySize(24, 24).setCollideWorldBounds(true);
    this.physics.world.setBounds(0, 0, this.rules.world.width, this.rules.world.height);

    for (const collectible of collectibles) {
      const coin = this.physics.add.staticImage(
        collectible.x, collectible.y, collectible.assetId ?? "default-coin",
      ).setDisplaySize(20, 20).refreshBody();
      this.physics.add.overlap(this.player, coin, () => {
        if (this.ended || !coin.active) return;
        coin.disableBody(true, true);
        this.score += collectible.points;
        this.callbacks.score?.(this.score);
        if (win.type === "score" && this.score >= win.target) this.finish("won");
      });
    }

    for (const hazard of hazards) {
      const obstacle = this.physics.add.staticImage(
        hazard.x, hazard.y, hazard.assetId ?? "default-hazard",
      ).setDisplaySize(24, 24).refreshBody();
      this.physics.add.overlap(this.player, obstacle, () => this.finish("lost"));
    }

    if (win.type === "survive") this.time.delayedCall(win.seconds * 1_000, () => this.finish("won"));
    if (timeLimitSeconds) this.time.delayedCall(timeLimitSeconds * 1_000, () => this.finish("lost"));
    this.callbacks.score?.(0);
    this.callbacks.ready?.();
  }

  update() {
    if (this.ended) return;
    const { left, right, up, down } = this.arrows;
    const vector = new Phaser.Math.Vector2(
      Number(right.isDown) - Number(left.isDown),
      Number(down.isDown) - Number(up.isDown),
    ).normalize().scale(this.rules.player.speed);
    this.player.setVelocity(vector.x, vector.y);
  }

  private finish(result: "won" | "lost") {
    if (this.ended) return;
    this.ended = true;
    this.player.setVelocity(0, 0);
    this.callbacks.end?.(result);
  }

  private makeTexture(key: string, color: number) {
    const graphics = this.make.graphics({ x: 0, y: 0 }, false);
    graphics.fillStyle(color).fillRoundedRect(0, 0, 24, 24, 5);
    graphics.generateTexture(key, 24, 24);
    graphics.destroy();
  }
}
