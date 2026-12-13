# Implementation Plan - Fix Sound Cannon Explosion

## Problem
When a sound cannon detonates, `weaponsManager.ts` calls `this.explosions.playSoundCannonDestructionExplosion(center)`, but `ExplosionSystem` lacks this method (it only existed in `WeaponAudioEngine`), causing `Uncaught TypeError: this.explosions.playSoundCannonDestructionExplosion is not a function`.

## Proposed Changes
### `src/scene/explosionSystem.ts`
- Add `public playSoundCannonDestructionExplosion(pos: THREE.Vector3): void` to `ExplosionSystem`.
- Inside this method, call `this.triggerExplosion('soundCannonBlast', pos)` for visual blast effects (particles, lights, debris, shockwaves) and delegate to `this.manager.playSoundCannonExplode(pos)`.

## Verification Plan
- Run `compile_applet` and `lint_applet`.
- Verify the sound cannon detonation triggers successfully without console errors.
