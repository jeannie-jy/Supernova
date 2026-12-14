import Phaser from "phaser";
import type { GameRules } from "@supernova/shared";
import type { RuntimeCallbacks } from "./runtime";

type PlatformRules = Extract<GameRules, { mode: "platformer" }>;
type Rectangle = PlatformRules["ground"];

export class PlatformScene extends Phaser.Scene {
  private player!: Phaser.Physics.Arcade.Image;
  private arrows!: Phaser.Types.Input.Keyboard.CursorKeys;
  private ended = false;

  constructor(
    private readonly rules: PlatformRules,
    private readonly assets: Readonly<Record<string, string>>,
    private readonly callbacks: RuntimeCallbacks,
  ) {
    super("platformer");
  }

  preload() {
    for (const [id, url] of Object.entries(this.assets)) this.load.image(id, url);
  }

  create() {
    this.ended = false;
    const { player, world, backgroundAssetId, ground, platforms, goal } = this.rules;
    const keyboard = this.input.keyboard!;
    this.arrows = keyboard.createCursorKeys();
    if (backgroundAssetId) {
      this.add.image(0, 0, backgroundAssetId).setOrigin(0).setDisplaySize(world.width, world.height);
    }
    if (!this.textures.exists("platform-player")) {
      const graphics = this.make.graphics({ x: 0, y: 0 }, false);
      graphics.fillStyle(0x56e4cc).fillRoundedRect(0, 0, 24, 24, 5);
      graphics.generateTexture("platform-player", 24, 24);
      graphics.destroy();
    }
    this.player = this.physics.add.image(player.x, player.y, player.assetId ?? "platform-player")
      .setDisplaySize(24, 24).setCollideWorldBounds(true);
    this.physics.world.setBounds(0, 0, world.width, world.height, true, true, true, false);

    for (const platform of [ground, ...platforms]) {
      this.physics.add.collider(this.player, this.staticRectangle(platform, 0x526783));
    }

    const marker = goal.assetId
      ? this.physics.add.staticImage(goal.x + goal.width / 2, goal.y + goal.height / 2, goal.assetId)
        .setDisplaySize(goal.width, goal.height).refreshBody()
      : this.staticRectangle(goal, 0xffcb53);
    this.physics.add.overlap(this.player, marker, () => this.finish("won"));
    const jump = () => {
      if (!this.ended && (this.player.body?.blocked.down || this.player.body?.touching.down)) {
        this.player.setVelocityY(-this.rules.jumpSpeed);
      }
    };
    const restart = () => this.scene.restart();
    keyboard.on("keydown-SPACE", jump);
    keyboard.on("keydown-UP", jump);
    keyboard.on("keydown-R", restart);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      keyboard.off("keydown-SPACE", jump);
      keyboard.off("keydown-UP", jump);
      keyboard.off("keydown-R", restart);
    });
    this.callbacks.score?.(0);
    this.callbacks.ready?.();
  }

  update() {
    if (this.ended) return;
    if (this.player.y > this.rules.fallBelow) {
      this.finish("lost");
      return;
    }

    const { left, right } = this.arrows;
    const horizontal = Number(right.isDown) - Number(left.isDown);
    this.player.setVelocityX(horizontal * this.rules.player.speed);
  }

  private staticRectangle(rectangle: Rectangle, color: number) {
    const { x, y, width, height } = rectangle;
    const shape = this.add.rectangle(x + width / 2, y + height / 2, width, height, color);
    this.physics.add.existing(shape, true);
    (shape.body as Phaser.Physics.Arcade.StaticBody).updateFromGameObject();
    return shape;
  }

  private finish(result: "won" | "lost") {
    if (this.ended) return;
    this.ended = true;
    this.player.disableBody(false, false);
    this.callbacks.end?.(result);
  }
}
