import Monkey from '../sprites/monkey.js';

// The sheet packs seven poses of different sizes with no gutters, so a
// uniform 130x98 grid slices through neighboring frames and crops the body.
const NEMESIS_ATLAS_KEY = 'nemesis';
const NEMESIS_MAX_FRAME_WIDTH = 132;
const NEMESIS_MAX_FRAME_HEIGHT = 165;

export default class Nemesis extends Phaser.Scene {
  constructor() {
    super({ key: 'Game13' });
  }

  preload() {
    this.load.atlas(NEMESIS_ATLAS_KEY, './assets/nemesis-rocket.png', './assets/nemesis-rocket.json');
    this.load.atlas('explosion', './assets/explosion.png', './assets/explosion.json');
    this.load.image('monkey', './assets/monkey.png');
    this.load.spritesheet('blood', './assets/blood.png', {
      frameWidth: 88,
      frameHeight: 71,
      endFrame: 9
    });
  }

  create() {
    const gameWidth = this.game.config.width;
    const gameHeight = this.game.config.height;

    // Integer scale that keeps the largest pose fully on screen.
    const nemScale = Math.max(1, Math.floor(Math.min(
      gameWidth / NEMESIS_MAX_FRAME_WIDTH,
      gameHeight / NEMESIS_MAX_FRAME_HEIGHT
    )));

    this.nemesisScale = nemScale;
    this.floorY = gameHeight;
    this.idleBob = null;

    this.monkey = new Monkey({
      scene: this,
      x: gameWidth,
      y: gameHeight
    });
    this.monkey.x -= this.monkey.displayWidth / 2;

    this.anims.create({
      key: 'nemesis-idle',
      frames: this.anims.generateFrameNames(NEMESIS_ATLAS_KEY, {
        prefix: 'atlas_s',
        start: 0,
        end: 0
      }),
      frameRate: 1,
      repeat: -1
    });

    this.anims.create({
      key: 'nemesis-shoot',
      frames: this.anims.generateFrameNames(NEMESIS_ATLAS_KEY, {
        prefix: 'atlas_s',
        start: 1,
        end: 6
      }),
      frameRate: 8,
      repeat: 0
    });

    // Lower the launcher from the firing pose back to the relaxed stance.
    this.anims.create({
      key: 'nemesis-recover',
      frames: [
        { key: NEMESIS_ATLAS_KEY, frame: 'atlas_s5' },
        { key: NEMESIS_ATLAS_KEY, frame: 'atlas_s1' },
        { key: NEMESIS_ATLAS_KEY, frame: 'atlas_s0' }
      ],
      frameRate: 7,
      repeat: 0
    });

    this.anims.create({
        key: 'explode',
        frames: [
            { key: 'explosion', frame: 'muzzleflash1' },
            { key: 'explosion', frame: 'muzzleflash2' },
            { key: 'explosion', frame: 'muzzleflash3' },
            { key: 'explosion', frame: 'muzzleflash7' }
        ],
        frameRate: 24,
        repeat: 0
    });

    this.nemesis = this.add.sprite(0, gameHeight, NEMESIS_ATLAS_KEY, 'atlas_s0');
    this.nemesis.setScale(nemScale);
    this.plantNemesis();
    this.nemesis.play('nemesis-idle');
    this.startIdleBob();

    this.nemesis.on('animationupdate', () => {
      if (this.nemesis.anims.currentAnim?.key !== 'nemesis-idle') {
        this.plantNemesis();
      }
    });

    this.nemesis.on('animationcomplete', (animation) => {
      if (animation.key === 'nemesis-shoot') {
        this.createRocket();
        this.stopIdleBob();
        this.plantNemesis();
        this.nemesis.play('nemesis-recover');
      } else if (animation.key === 'nemesis-recover') {
        this.plantNemesis();
        this.nemesis.play('nemesis-idle');
        this.startIdleBob();
      }
    });

    this.time.delayedCall(1000, () => {
      this.stopIdleBob();
      this.plantNemesis();
      this.nemesis.play('nemesis-shoot');
    });
  }

  plantNemesis() {
    this.nemesis.setOrigin(0, 1);
    this.nemesis.x = 0;
    this.nemesis.y = this.floorY;
  }

  startIdleBob() {
    this.stopIdleBob();
    this.plantNemesis();
    // Lift only, so the boots never drop through the bottom of the screen.
    const lift = Math.max(2, this.nemesisScale * 2);
    this.idleBob = this.tweens.add({
      targets: this.nemesis,
      y: this.floorY - lift,
      duration: 780,
      yoyo: true,
      repeat: -1,
      ease: 'Sine.easeInOut'
    });
  }

  stopIdleBob() {
    if (this.idleBob) {
      this.idleBob.stop();
      this.idleBob = null;
    }
  }

  createRocket() {
    const rocket = this.add.graphics();
    rocket.fillStyle(0x808080, 1); // Grey
    rocket.fillRect(0, 0, 20, 8);
    rocket.fillStyle(0xff0000, 1); // Red
    rocket.fillTriangle(20, -2, 20, 10, 25, 4);
    const rocketTexture = rocket.generateTexture('rocket');
    rocket.destroy();

    const rocketSprite = this.physics.add.sprite(this.nemesis.x + this.nemesis.displayWidth - 20, this.nemesis.y - this.nemesis.displayHeight / 2 - 40, 'rocket');
    this.physics.moveTo(rocketSprite, this.monkey.x, this.monkey.y, 500);
    this.physics.add.overlap(rocketSprite, this.monkey, this.hitMonkey, null, this);
  }

  hitMonkey(rocket, monkey) {
    const gameWidth = this.game.config.width;
    const explosion = this.add.sprite(monkey.x, monkey.y, 'explosion');
    // Clamp explosion so it doesn't extend past the right edge
    const maxExplosionScale = Math.max(1, Math.floor((gameWidth - monkey.x) * 2 / explosion.width));
    explosion.setScale(Math.min(3, maxExplosionScale));
    explosion.play('explode');
    rocket.destroy();
    monkey.destroy();
    document.dispatchEvent(new CustomEvent('enemy-defeated'));
  }
}
