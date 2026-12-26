type ColoredCell = { x: number; y: number; color: string };
type Particle = ColoredCell & { vx: number; vy: number; size: number; age: number; lifetime: number };
type Trail = ColoredCell & { distance: number; age: number };

const TRAIL_LIFETIME = 160;

export class BoardEffects {
    private readonly reducedMotion = matchMedia('(prefers-reduced-motion: reduce)');
    private particles: Particle[] = [];
    private trails: Trail[] = [];
    private shakeTime = 0;
    private shakeDuration = 0;
    private shakeStrength = 0;

    constructor(private readonly context: CanvasRenderingContext2D) {}

    shake(strength: number, duration: number) {
        if (this.reducedMotion.matches) return;
        if (this.shakeTime > 0 && strength < this.shakeStrength * this.shakeTime / this.shakeDuration) return;
        this.shakeStrength = strength;
        this.shakeTime = this.shakeDuration = duration;
    }

    burst(cell: ColoredCell, count: number) {
        if (this.reducedMotion.matches) return;
        for (let i = 0; i < count; i++) {
            this.particles.push({
                x: cell.x + 0.2 + Math.random() * 0.6,
                y: cell.y + 0.2 + Math.random() * 0.6,
                color: cell.color,
                vx: (Math.random() - 0.5) * 9,
                vy: -2 - Math.random() * 6,
                size: 0.055 + Math.random() * 0.1,
                age: 0,
                lifetime: 260 + Math.random() * 240,
            });
        }
    }

    trail(cell: ColoredCell, distance: number) {
        if (distance > 0 && !this.reducedMotion.matches) {
            this.trails.push({ ...cell, distance, age: 0 });
        }
    }

    draw(delta: number) {
        const ctx = this.context;
        if (this.shakeTime > 0) {
            this.shakeTime = Math.max(0, this.shakeTime - delta);
            const strength = this.shakeStrength * this.shakeTime / this.shakeDuration;
            const phase = this.shakeTime * 0.13;
            ctx.canvas.style.transform = strength > 0
                ? `translate(${Math.sin(phase) * strength}px, ${Math.cos(phase * 1.7) * strength}px)`
                : '';
        }

        ctx.save();
        this.trails = this.trails.filter(trail => {
            trail.age += delta;
            if (trail.age >= TRAIL_LIFETIME) return false;
            const gradient = ctx.createLinearGradient(0, trail.y, 0, trail.y + trail.distance);
            gradient.addColorStop(0, 'transparent');
            gradient.addColorStop(1, trail.color);
            ctx.fillStyle = gradient;
            ctx.globalAlpha = 0.42 * (1 - trail.age / TRAIL_LIFETIME);
            ctx.fillRect(trail.x + 0.12, trail.y + 0.5, 0.76, trail.distance);
            return true;
        });
        this.particles = this.particles.filter(particle => {
            particle.age += delta;
            if (particle.age >= particle.lifetime) return false;
            const seconds = delta / 1000;
            particle.x += particle.vx * seconds;
            particle.y += particle.vy * seconds;
            particle.vy += 14 * seconds;
            ctx.fillStyle = particle.color;
            ctx.globalAlpha = 1 - particle.age / particle.lifetime;
            ctx.fillRect(particle.x, particle.y, particle.size, particle.size);
            return true;
        });
        ctx.restore();
    }

    reset() {
        this.particles = [];
        this.trails = [];
        this.shakeTime = 0;
        this.context.canvas.style.transform = '';
    }
}
