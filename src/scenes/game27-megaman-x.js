import Monkey from '../sprites/monkey.js';

const ATLAS_KEY = 'megaman-x';
const BUSTER_KEY = 'megaman-x-buster';

const IDLE_FRAME = 'megaman-x-idle';
const CHARGE_FRAME = 'megaman-x-charge';
const FLAME_FRAMES = ['megaman-x-flame-0', 'megaman-x-flame-1', 'megaman-x-flame-2'];

const IDLE_ANIM = 'megaman-x-idle-loop';
const FLAME_ANIM = 'megaman-x-flame-loop';

// Integer scale keeps the 32px frames pixel-perfect next to the monkey (15px * 6).
const X_SCALE = 3;
const FLAME_SCALE = 3;
const BUSTER_SCALE = 3;

const IDLE_FPS = 4;
const FLAME_FPS = 10;
const IDLE_DURATION_MS = 2200;
const CHARGE_HOLD_MS = 280;
const BUSTER_SPEED = 280;
const MONKEY_HEALTH = 1;

export default class Game extends Phaser.Scene {
    constructor() {
        super({ key: 'Game27' });
    }

    preload() {
        this.load.atlas(ATLAS_KEY, './assets/megaman-x.png', './assets/megaman-x.json');
        this.load.image(BUSTER_KEY, './assets/megaman-x-buster.png');

        this.load.image('monkey', './assets/monkey.png');
        this.load.atlas('explosion', './assets/explosion.png', './assets/explosion.json');
        this.load.spritesheet('blood', './assets/blood.png', {
            frameWidth: 88,
            frameHeight: 71,
            endFrame: 9
        });
        this.load.spritesheet('bone', './assets/bone.png', {
            frameWidth: 18,
            frameHeight: 18
        });
        this.load.spritesheet('muscle', './assets/muscle.png', {
            frameWidth: 23,
            frameHeight: 22
        });

        this.load.audio('busterImpact', './assets/mk3-00500-explosion.wav');
    }

    create() {
        this.shotFired = false;
        this.monkeyDefeated = false;
        this.buster = null;
        this.busterOverlap = null;

        const width = this.game.config.width;
        const height = this.game.config.height;

        this.pinNearest(ATLAS_KEY);
        this.pinNearest(BUSTER_KEY);
        this.pinNearest('monkey');

        this.createScenery(width, height);
        this.createAnimations();
        this.createMonkey(width, height);
        this.createMegaMan(width, height);
        this.createFlames();

        this.impactSound = this.sound.add('busterImpact', { volume: 1 });

        this.idleTimer = this.time.delayedCall(IDLE_DURATION_MS, () => this.chargeAndFire());

        this.events.once('shutdown', () => this.cleanup());
        this.events.once('destroy', () => this.cleanup());
    }

    pinNearest(key) {
        const texture = this.textures.get(key);
        if (!texture || typeof texture.setFilter !== 'function') {
            return;
        }
        try {
            texture.setFilter(Phaser.Textures.FilterMode.NEAREST);
        } catch (_) {
            // pixelArt on the game config already requests nearest-neighbor sampling
        }
    }

    createScenery(width, height) {
        this.cameras.main.setBackgroundColor('#14081c');

        // Night sky over a ruined highway: stacked bands, no smoothing.
        this.add.rectangle(width / 2, 0, width, Math.round(height * 0.42), 0x1a0c28)
            .setOrigin(0.5, 0)
            .setDepth(0);
        this.add.rectangle(width / 2, Math.round(height * 0.42), width, Math.round(height * 0.22), 0x241433)
            .setOrigin(0.5, 0)
            .setDepth(0);

        // Distant wrecked overpass blocks.
        const skylineY = Math.round(height * 0.58);
        const blocks = [
            [0.08, 28, 36],
            [0.18, 18, 22],
            [0.31, 34, 48],
            [0.46, 16, 18],
            [0.62, 26, 30],
            [0.78, 22, 40],
            [0.90, 30, 26]
        ];
        blocks.forEach(([nx, bw, bh]) => {
            this.add.rectangle(Math.round(width * nx), skylineY, bw, bh, 0x0d0714)
                .setOrigin(0.5, 1)
                .setDepth(0);
        });

        const floorHeight = Math.round(height * 0.14);
        this.floorY = height;
        this.add.rectangle(width / 2, height, width, floorHeight, 0x1b1220)
            .setOrigin(0.5, 1)
            .setDepth(0);
        this.add.rectangle(width / 2, height - floorHeight, width, 2, 0x3a2450)
            .setOrigin(0.5, 0)
            .setDepth(0);

        // Broken lane dashes along the ruined road.
        for (let x = 10; x < width; x += 28) {
            this.add.rectangle(x, height - Math.round(floorHeight * 0.45), 12, 2, 0x4a3060)
                .setOrigin(0, 0.5)
                .setDepth(0);
        }
    }

    createAnimations() {
        const ensureAnim = (config) => {
            if (!this.anims.exists(config.key)) {
                this.anims.create(config);
            }
        };

        // Neutral stance, then the arm-raised charge pose, looping on the rubble.
        ensureAnim({
            key: IDLE_ANIM,
            frames: [
                { key: ATLAS_KEY, frame: IDLE_FRAME },
                { key: ATLAS_KEY, frame: IDLE_FRAME },
                { key: ATLAS_KEY, frame: CHARGE_FRAME }
            ],
            frameRate: IDLE_FPS,
            repeat: -1
        });

        ensureAnim({
            key: FLAME_ANIM,
            frames: FLAME_FRAMES.map((frame) => ({ key: ATLAS_KEY, frame })),
            frameRate: FLAME_FPS,
            repeat: -1
        });
    }

    createMonkey(width, height) {
        this.monkey = new Monkey({
            scene: this,
            x: width,
            y: height
        });

        this.monkey.x -= this.monkey.displayWidth / 2;
        this.monkey.health = MONKEY_HEALTH;
        this.monkey.setDepth(2);

        this.monkey.body.setSize(this.monkey.width, this.monkey.height);
        this.monkey.body.setOffset(0, 0);
        this.monkey.body.setAllowGravity(false);
        this.monkey.body.setImmovable(true);
    }

    createMegaMan(width, height) {
        // Stand on the left of the ruined road, rubble sitting on the floor.
        this.megaMan = this.add.sprite(0, height, ATLAS_KEY, IDLE_FRAME);
        this.megaMan.setOrigin(0.5, 1);
        this.megaMan.setScale(X_SCALE);
        this.megaMan.setFlipX(true);
        this.megaMan.setDepth(4);
        this.megaMan.x = Math.round(this.megaMan.displayWidth / 2) + 10;
        // Keep the rubble's last rows on screen; origin is the sprite feet.
        this.megaMan.y = height - 2;
        this.megaMan.play(IDLE_ANIM);
    }

    createFlames() {
        const baseX = this.megaMan.x;
        const baseY = this.megaMan.y;
        const offsets = [
            { x: -28, y: 0, delay: 0 },
            { x: -14, y: 2, delay: 80 },
            { x: 16, y: 1, delay: 140 },
            { x: 30, y: 0, delay: 40 }
        ];

        this.flames = offsets.map((spot, index) => {
            const flame = this.add.sprite(baseX + spot.x, baseY + spot.y, ATLAS_KEY, FLAME_FRAMES[index % FLAME_FRAMES.length]);
            flame.setOrigin(0.5, 1);
            flame.setScale(FLAME_SCALE);
            flame.setDepth(3);
            flame.play(FLAME_ANIM);
            if (flame.anims.currentAnim) {
                flame.anims.setCurrentFrame(flame.anims.currentAnim.frames[index % FLAME_FRAMES.length]);
            }
            flame.anims.msPerFrame = 1000 / FLAME_FPS;
            return flame;
        });
    }

    chargeAndFire() {
        if (this.shotFired || !this.megaMan) {
            return;
        }

        this.megaMan.anims.stop();
        this.megaMan.setFrame(CHARGE_FRAME);

        this.time.delayedCall(CHARGE_HOLD_MS, () => this.fireBuster());
    }

    fireBuster() {
        if (this.shotFired || !this.megaMan) {
            return;
        }
        this.shotFired = true;

        // FlipX faces Mega Man toward the monkey; the shot leaves the raised buster.
        const startX = this.megaMan.x + Math.round(this.megaMan.displayWidth * 0.38);
        const startY = this.megaMan.y - Math.round(this.megaMan.displayHeight * 0.62);

        this.buster = this.physics.add.sprite(startX, startY, BUSTER_KEY);
        this.buster.setScale(BUSTER_SCALE);
        this.buster.setDepth(5);
        this.buster.body.setAllowGravity(false);
        this.buster.body.setSize(this.buster.width, this.buster.height);
        this.buster.setVelocityX(BUSTER_SPEED);

        this.cameras.main.shake(120, 0.005);

        this.busterOverlap = this.physics.add.overlap(
            this.buster,
            this.monkey,
            () => this.onBusterHit(),
            () => this.canBusterHit(),
            this
        );
    }

    canBusterHit() {
        return !this.monkeyDefeated && !!this.monkey && this.monkey.active && !!this.buster && this.buster.active;
    }

    onBusterHit() {
        if (this.monkeyDefeated || !this.monkey || !this.monkey.active) {
            return;
        }
        this.monkeyDefeated = true;

        if (this.busterOverlap) {
            this.physics.world.removeCollider(this.busterOverlap);
            this.busterOverlap = null;
        }

        if (this.buster) {
            this.buster.destroy();
            this.buster = null;
        }

        this.impactSound.play();
        this.cameras.main.shake(320, 0.02);
        this.cameras.main.flash(120, 120, 220, 255);

        const isDead = this.monkey.damage({ damagePoints: this.monkey.health });
        if (isDead) {
            document.dispatchEvent(new CustomEvent('enemy-defeated'));
        }
    }

    update() {
        if (this.buster && this.buster.active && this.buster.x > this.game.config.width + 24) {
            this.buster.destroy();
            this.buster = null;
        }
    }

    cleanup() {
        if (this.idleTimer) {
            this.idleTimer.remove(false);
            this.idleTimer = null;
        }

        if (this.busterOverlap) {
            this.physics.world?.removeCollider(this.busterOverlap);
            this.busterOverlap = null;
        }
    }
}
