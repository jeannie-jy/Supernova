import Phaser from "phaser";
import type { GameRules } from "@supernova/shared";
import type { RuntimeCallbacks } from "./runtime";

type PlatformRules = Extract<GameRules, { mode: "platformer" }>;
type Rectangle = PlatformRules["ground"];
const palettes = {
  forest: { edge: 0x9ab878, soil: 0x32483e, tile: 0x57664a, suit: 0x4d8a73, scarf: 0xf3b976 },
  ice: { edge: 0x92d6e1, soil: 0x314766, tile: 0x54789a, suit: 0x537da6, scarf: 0xf2a885 },
  desert: { edge: 0xe7ad72, soil: 0x694350, tile: 0x976456, suit: 0x617c89, scarf: 0xf0bc61 },
  space: { edge: 0x777caa, soil: 0x272743, tile: 0x4d496f, suit: 0x56739b, scarf: 0xf3966d },
};

export class PlatformScene extends Phaser.Scene {
  private player!: Phaser.Physics.Arcade.Image;
  private arrows!: Phaser.Types.Input.Keyboard.CursorKeys;
  private jumpFlashUntil = 0;
  private backdrop?: Phaser.GameObjects.TileSprite;
  private actor?: Phaser.GameObjects.Graphics;
  private guardian?: Phaser.GameObjects.Graphics;
  private crystal?: Phaser.GameObjects.Rectangle;
  private hud?: Phaser.GameObjects.Text;
  private beacon?: Phaser.GameObjects.Graphics;
  private goalTouched = false;
  private facing = 1;
  private health = 3;
  private enemyHealth = 0;
  private hasCore = false;
  private attackUntil = 0;
  private hurtUntil = 0;

  private get palette() {
    return palettes[this.rules.pixelPalette ?? "space"];
  }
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
    this.jumpFlashUntil = 0;
    this.facing = 1;
    this.health = 3;
    this.enemyHealth = this.rules.guardian?.health ?? 0;
    this.hasCore = false;
    this.attackUntil = 0;
    this.hurtUntil = 0;
    this.crystal = undefined;
    this.goalTouched = false;
    const { player, world, backgroundAssetId, ground, platforms, goal } = this.rules;
    const keyboard = this.input.keyboard!;
    this.arrows = keyboard.createCursorKeys();
    if (backgroundAssetId) {
      const camera = this.cameras.main;
      const frame = this.textures.getFrame(backgroundAssetId);
      const cover = Math.max(camera.width / frame.width, camera.height / frame.height);
      this.backdrop = this.add.tileSprite(0, 0, camera.width, camera.height, backgroundAssetId)
        .setOrigin(0).setScrollFactor(0).setTileScale(cover);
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
    this.cameras.main.setBounds(0, 0, world.width, world.height)
      .startFollow(this.player, true, 1, 1);

    for (const platform of [ground, ...platforms]) {
      this.physics.add.collider(this.player, this.staticRectangle(platform, 0x526783));
    }

    const marker = goal.assetId
      ? this.physics.add.staticImage(goal.x + goal.width / 2, goal.y + goal.height / 2, goal.assetId)
        .setDisplaySize(goal.width, goal.height).refreshBody()
      : this.staticRectangle(goal, 0xffcb53);
    this.physics.add.overlap(this.player, marker, () => {
      if (!this.rules.guardian || this.hasCore) this.finish("won");
      else this.goalTouched = true;
    });
    if ((this.rules.guardian || this.rules.pixelPalette) && !player.assetId) {
      this.player.setAlpha(0);
      this.actor = this.add.graphics().setDepth(3);
    }
    if (this.rules.guardian) {
      this.guardian = this.add.graphics().setDepth(2);
    }
    if (this.rules.guardian || this.rules.pixelPalette) {
      this.beacon = this.add.graphics().setDepth(1);
      marker.setAlpha(0);
    }
    if (this.rules.guardian) {
      this.hud = this.add.text(12, 12, "", {
        fontFamily: "sans-serif", fontSize: "12px", color: "#eff8ff",
        backgroundColor: "#171e38", padding: { x: 8, y: 5 },
      }).setScrollFactor(0).setDepth(5);
      this.refreshHud();
    }
    const jump = () => {
      if (!this.ended && (this.player.body?.blocked.down || this.player.body?.touching.down)) {
        this.player.setVelocityY(-this.rules.jumpSpeed);
        this.jumpFlashUntil = this.time.now + 180;
      }
    };
    const restart = () => this.scene.restart();
    keyboard.on("keydown-SPACE", jump);
    keyboard.on("keydown-UP", jump);
    keyboard.on("keydown-R", restart);
    const attack = () => this.swing();
    keyboard.on("keydown-J", attack);
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, () => {
      keyboard.off("keydown-SPACE", jump);
      keyboard.off("keydown-UP", jump);
      keyboard.off("keydown-R", restart);
      keyboard.off("keydown-J", attack);
    });
    if (!this.rules.guardian && !this.rules.pixelPalette) this.callbacks.score?.(0);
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
    if (horizontal) {
      this.facing = horizontal;
      this.player.setFlipX(horizontal < 0);
    }
    this.player.setTint(this.time.now < this.jumpFlashUntil ? 0xd3f3ff : 0xffffff);
    if (this.backdrop) this.backdrop.tilePositionX = this.cameras.main.scrollX * 0.24;
    if (this.rules.guardian) this.updateEncounter();
    this.drawActor(this.time.now);
    this.drawBeacon();
  }

  private refreshHud() {
    this.hud?.setText(`生命 ${this.health}/3   ·   星核 ${this.hasCore ? "1/1" : "0/1"}   ·   J 攻击   R 重开`);
  }

  private swing() {
    const enemy = this.rules.guardian;
    if (!enemy || this.ended || this.time.now < this.attackUntil) return;
    this.attackUntil = this.time.now + 300;
    const distance = (enemy.x - this.player.x) * this.facing;
    if (this.enemyHealth && distance >= -3 && distance < 53 && Math.abs(enemy.y - this.player.y) < 32) {
      this.enemyHealth--;
      if (!this.enemyHealth) {
        this.crystal = this.add.rectangle(enemy.x, enemy.y, 11, 11, 0x71f1ec).setAngle(45);
      }
    }
  }

  private updateEncounter() {
    const enemy = this.rules.guardian!;
    const now = this.time.now;
    if (this.enemyHealth && now >= this.hurtUntil && Phaser.Math.Distance.Between(this.player.x, this.player.y, enemy.x, enemy.y) < 23) {
      this.hurtUntil = now + 900;
      this.health--;
      this.refreshHud();
      if (!this.health) this.finish("lost");
    }
    if (this.crystal && Phaser.Math.Distance.Between(this.player.x, this.player.y, enemy.x, enemy.y) < 22) {
      this.crystal.destroy();
      this.crystal = undefined;
      this.hasCore = true;
      this.refreshHud();
    }
    this.guardian?.clear();
    if (this.enemyHealth) {
      const g = this.guardian!;
      g.setPosition(enemy.x, enemy.y);
      g.fillStyle(0x211c3b).fillRect(-15, -16, 30, 27);
      g.fillStyle(0x74477f).fillRect(-13, -12, 26, 17).fillRect(-13, 7, 8, 7).fillRect(5, 7, 8, 7);
      g.fillStyle(0xfdb47a).fillRect(-4, -8, 8, 4);
      g.fillStyle(0xf08b90).fillRect(-12, -21, 24 * this.enemyHealth / enemy.health, 2);
    }
    if (this.goalTouched) {
      this.hud?.setText("信标锁定   ·   需要星核");
      this.goalTouched = false;
    } else if (this.hud?.text.startsWith("信标锁定")) {
      this.refreshHud();
    }
  }

  private drawBeacon() {
    const { x, y, width, height } = this.rules.goal;
    const unlocked = !this.rules.guardian || this.hasCore;
    this.beacon?.clear()
      .fillStyle(0x443956).fillRect(x, y, width, height)
      .fillStyle(unlocked ? 0x71f1ec : 0xc27384).fillRect(x + 4, y + 4, width - 8, height - 8)
      .fillStyle(unlocked ? 0x477d90 : 0x252d49).fillRect(x + 8, y + 8, width - 16, height - 8);
  }

  private drawActor(now: number) {
    const g = this.actor;
    if (!g) return;
    const { velocity, blocked, touching } = this.player.body!;
    const grounded = blocked.down || touching.down;
    const stride = !grounded ? (velocity.y < 0 ? 2 : -2) :
      velocity.x ? (Math.floor(now / 90) % 2 ? 3 : -3) : 0;
    g.clear().setPosition(Math.round(this.player.x), Math.round(this.player.y)).setScale(this.facing, 1);
    g.setAlpha(now < this.hurtUntil && Math.floor(now / 65) % 2 ? 0.35 : 1);
    g.fillStyle(0x182544).fillRect(-8, -15, 16, 15).fillRect(-7, -3, 14, 11);
    g.fillStyle(0xfae2bd).fillRect(-6, -14, 13, 11);
    g.fillStyle(0x489fb6).fillRect(1, -12, 7, 6);
    g.fillStyle(this.palette.suit).fillRect(-5, -3, 11, 9);
    g.fillStyle(this.palette.scarf).fillRect(-10 - Math.abs(stride), -4, 15 + Math.abs(stride), 3);
    g.fillStyle(0xd1e6e9).fillRect(-6, 6, 4, 6 - stride).fillRect(2, 6, 5, 6 + stride);
    if (now < this.attackUntil - 130) {
      g.fillStyle(0x7cf6e2).fillRect(8, -6, 23, 3).fillRect(13, -9, 13, 2);
    }
  }

  private staticRectangle(rectangle: Rectangle, color: number) {
    const { x, y, width, height } = rectangle;
    const shape = this.add.rectangle(x + width / 2, y + height / 2, width, height, color);
    if (color === 0x526783 && (this.rules.guardian || this.rules.pixelPalette)) {
      const tiles = this.add.graphics();
      tiles.fillStyle(this.palette.soil).fillRect(x, y, width, height);
      tiles.fillStyle(this.palette.edge).fillRect(x, y, width, 3);
      for (let edge = x + 7; edge + 8 < x + width; edge += 16) {
        tiles.fillStyle(this.palette.tile).fillRect(edge, y + 6, 8, 3);
      }
    }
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
