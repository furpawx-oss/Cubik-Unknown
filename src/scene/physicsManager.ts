import * as CANNON from 'cannon-es';
import * as THREE from 'three';

export interface PhysicsProfile {
  mass: number;
  shape: 'box' | 'sphere' | 'cylinder';
  dimensions: [number, number, number]; // [x, y, z] or [radius, height, segments] or [radius, 0, 0]
  friction: number;
  restitution: number;
  linearDamping?: number;
  angularDamping?: number;
  ccd?: boolean;
}

export const PHYSICS_PROFILES: Record<string, PhysicsProfile> = {
  faca: {
    mass: 0.65,
    shape: 'box',
    dimensions: [0.08, 0.04, 0.42],
    friction: 0.65,
    restitution: 0.12,
    linearDamping: 0.05,
    angularDamping: 0.15,
    ccd: true,
  },
  mina: {
    mass: 3.4,
    shape: 'cylinder',
    dimensions: [0.28, 0.08, 16],
    friction: 0.8,
    restitution: 0.14,
    linearDamping: 0.1,
    angularDamping: 0.35,
  },
  turret: {
    mass: 14.5,
    shape: 'box',
    dimensions: [0.28, 0.48, 0.28],
    friction: 0.85,
    restitution: 0.08,
    linearDamping: 0.15,
    angularDamping: 0.4,
  },
  pulso: {
    mass: 2.2,
    shape: 'sphere',
    dimensions: [0.18, 0, 0],
    friction: 0.55,
    restitution: 0.35,
    linearDamping: 0.05,
    angularDamping: 0.08,
  },
  sonar: {
    mass: 7.8,
    shape: 'box',
    dimensions: [0.25, 0.25, 0.48],
    friction: 0.75,
    restitution: 0.12,
    linearDamping: 0.12,
    angularDamping: 0.3,
  },
  cabeca: {
    mass: 5.2,
    shape: 'sphere',
    dimensions: [0.22, 0, 0],
    friction: 0.6,
    restitution: 0.25,
    linearDamping: 0.08,
    angularDamping: 0.12,
  },
  braco: {
    mass: 4.0,
    shape: 'box',
    dimensions: [0.14, 0.32, 0.14],
    friction: 0.7,
    restitution: 0.15,
    linearDamping: 0.1,
    angularDamping: 0.25,
  },
  perna: {
    mass: 6.5,
    shape: 'box',
    dimensions: [0.16, 0.36, 0.16],
    friction: 0.72,
    restitution: 0.14,
    linearDamping: 0.1,
    angularDamping: 0.25,
  },
  destroco: {
    mass: 1.8,
    shape: 'box',
    dimensions: [0.15, 0.12, 0.18],
    friction: 0.7,
    restitution: 0.2,
    linearDamping: 0.08,
    angularDamping: 0.2,
  },
  medico: {
    mass: 0.8,
    shape: 'box',
    dimensions: [0.16, 0.1, 0.16],
    friction: 0.65,
    restitution: 0.18,
    linearDamping: 0.08,
    angularDamping: 0.25,
  },
};

export interface ActivePhysicsProp {
  id: number | string;
  kind: string;
  mesh: THREE.Object3D;
  body: CANNON.Body;
  createdAt: number;
  profile: PhysicsProfile;
  isFading?: boolean;
  fadeProgress?: number;
  onImpact?: (impactEnergy: number, hitPos: THREE.Vector3) => void;
}

export class PhysicsManager {
  private readonly world: CANNON.World;
  private readonly groundBody: CANNON.Body;
  private readonly wallBodies: CANNON.Body[] = [];
  private readonly props = new Map<number | string, ActivePhysicsProp>();
  private readonly maxDynamicProps = 48;
  private disposed = false;

  // Scratch vectors for math
  private readonly _tempVec = new THREE.Vector3();
  private readonly _impulseCannon = new CANNON.Vec3();

  constructor(boundHalfSize = 64) {
    this.world = new CANNON.World();
    this.world.gravity.set(0, -28.0, 0);
    this.world.broadphase = new CANNON.SAPBroadphase(this.world);
    this.world.allowSleep = true;

    const solver = new CANNON.GSSolver();
    solver.iterations = 18;
    solver.tolerance = 0.001;
    this.world.solver = solver;

    const groundMat = new CANNON.Material('ground');
    const propMat = new CANNON.Material('prop');
    const contactMat = new CANNON.ContactMaterial(groundMat, propMat, {
      friction: 0.7,
      restitution: 0.15,
      contactEquationStiffness: 1e7,
      contactEquationRelaxation: 3,
    });
    this.world.addContactMaterial(contactMat);

    // Static Ground Plane (y = 0)
    this.groundBody = new CANNON.Body({
      mass: 0,
      material: groundMat,
    });
    this.groundBody.addShape(new CANNON.Plane());
    this.groundBody.quaternion.setFromEuler(-Math.PI / 2, 0, 0);
    this.world.addBody(this.groundBody);

    // Bounding walls
    const wallExt = 100;
    const wallDefs: Array<{ pos: [number, number, number]; rot: [number, number, number] }> = [
      { pos: [0, 10, -boundHalfSize], rot: [0, 0, 0] },
      { pos: [0, 10, boundHalfSize], rot: [0, Math.PI, 0] },
      { pos: [-boundHalfSize, 10, 0], rot: [0, Math.PI / 2, 0] },
      { pos: [boundHalfSize, 10, 0], rot: [0, -Math.PI / 2, 0] },
    ];
    for (const w of wallDefs) {
      const b = new CANNON.Body({ mass: 0, material: groundMat });
      b.addShape(new CANNON.Box(new CANNON.Vec3(wallExt, 40, 1)));
      b.position.set(w.pos[0], w.pos[1], w.pos[2]);
      b.quaternion.setFromEuler(w.rot[0], w.rot[1], w.rot[2]);
      this.world.addBody(b);
      this.wallBodies.push(b);
    }
  }

  public registerProp(
    id: number | string,
    mesh: THREE.Object3D,
    kind: string,
    pos: THREE.Vector3,
    quat: THREE.Quaternion,
    velocity?: THREE.Vector3,
    angularVelocity?: THREE.Vector3,
    onImpact?: (impactEnergy: number, hitPos: THREE.Vector3) => void,
  ): ActivePhysicsProp {
    this.removeProp(id);

    const profile = PHYSICS_PROFILES[kind] || PHYSICS_PROFILES.destroco;
    let shape: CANNON.Shape;

    if (profile.shape === 'sphere') {
      shape = new CANNON.Sphere(profile.dimensions[0]);
    } else if (profile.shape === 'cylinder') {
      shape = new CANNON.Cylinder(
        profile.dimensions[0],
        profile.dimensions[0],
        profile.dimensions[1],
        profile.dimensions[2] || 16,
      );
    } else {
      shape = new CANNON.Box(
        new CANNON.Vec3(
          profile.dimensions[0] * 0.5,
          profile.dimensions[1] * 0.5,
          profile.dimensions[2] * 0.5,
        ),
      );
    }

    const body = new CANNON.Body({
      mass: profile.mass,
      linearDamping: profile.linearDamping ?? 0.08,
      angularDamping: profile.angularDamping ?? 0.2,
      allowSleep: true,
      sleepSpeedLimit: 0.12,
      sleepTimeLimit: 0.8,
    });
    body.addShape(shape);
    body.position.set(pos.x, Math.max(0.04, pos.y), pos.z);
    body.quaternion.set(quat.x, quat.y, quat.z, quat.w);

    if (velocity) {
      body.velocity.set(velocity.x, velocity.y, velocity.z);
    }
    if (angularVelocity) {
      body.angularVelocity.set(angularVelocity.x, angularVelocity.y, angularVelocity.z);
    }

    if (onImpact) {
      body.addEventListener('collide', (e: { body: CANNON.Body; contact?: CANNON.ContactEquation }) => {
        const speed = body.velocity.length();
        if (speed > 1.8) {
          const energy = 0.5 * profile.mass * speed * speed;
          const hitPos = new THREE.Vector3(body.position.x, body.position.y, body.position.z);
          onImpact(energy, hitPos);
        }
      });
    }

    this.world.addBody(body);

    const prop: ActivePhysicsProp = {
      id,
      kind,
      mesh,
      body,
      createdAt: performance.now(),
      profile,
      onImpact,
    };
    this.props.set(id, prop);

    this.pruneExcessProps();
    return prop;
  }

  public getProp(id: number | string): ActivePhysicsProp | undefined {
    return this.props.get(id);
  }

  public removeProp(id: number | string): void {
    const existing = this.props.get(id);
    if (!existing) return;
    this.world.removeBody(existing.body);
    this.props.delete(id);
  }

  public applyImpulseAt(
    center: THREE.Vector3,
    radius: number,
    maxForce: number,
    upwardBias = 0.35,
  ): void {
    for (const prop of this.props.values()) {
      const b = prop.body;
      const dx = b.position.x - center.x;
      const dy = b.position.y - center.y;
      const dz = b.position.z - center.z;
      const distSq = dx * dx + dy * dy + dz * dz;
      const rSq = radius * radius;
      if (distSq < rSq) {
        const dist = Math.max(0.1, Math.sqrt(distSq));
        const falloff = 1 - dist / radius;
        const force = maxForce * falloff;

        b.wakeUp();
        this._impulseCannon.set(
          (dx / dist) * force,
          ((dy / dist) + upwardBias) * force * 1.15,
          (dz / dist) * force,
        );
        b.applyImpulse(this._impulseCannon, b.position);
      }
    }
  }

  private pruneExcessProps(): void {
    if (this.props.size <= this.maxDynamicProps) return;
    let oldestKey: number | string | null = null;
    let oldestTime = Infinity;

    for (const [key, prop] of this.props.entries()) {
      if (prop.createdAt < oldestTime) {
        oldestTime = prop.createdAt;
        oldestKey = key;
      }
    }

    if (oldestKey !== null) {
      const p = this.props.get(oldestKey);
      if (p && !p.isFading) {
        p.isFading = true;
        p.fadeProgress = 1.0;
      }
    }
  }

  public update(dt: number): void {
    if (this.disposed) return;
    const clampedDt = Math.min(0.08, Math.max(0.001, dt));
    // Fixed timestep with substepping to prevent ground tunneling
    this.world.step(1 / 60, clampedDt, 4);

    const toRemove: Array<number | string> = [];

    for (const [id, prop] of this.props.entries()) {
      const b = prop.body;

      // Ensure clamped floor bounds: continuous floor safety
      if (b.position.y < 0.02) {
        b.position.y = 0.02;
        if (b.velocity.y < 0) {
          b.velocity.y = -b.velocity.y * (prop.profile.restitution || 0.1);
        }
      }

      // Sync physics body to Three.js mesh
      prop.mesh.position.set(b.position.x, b.position.y, b.position.z);
      prop.mesh.quaternion.set(b.quaternion.x, b.quaternion.y, b.quaternion.z, b.quaternion.w);

      // Handle gentle fade out for pruned props
      if (prop.isFading) {
        prop.fadeProgress = (prop.fadeProgress ?? 1.0) - clampedDt * 1.5;
        prop.mesh.scale.setScalar(Math.max(0.01, prop.fadeProgress));
        if (prop.fadeProgress <= 0.02) {
          toRemove.push(id);
        }
      }
    }

    for (const id of toRemove) {
      const p = this.props.get(id);
      if (p?.mesh.parent) {
        p.mesh.parent.remove(p.mesh);
      }
      this.removeProp(id);
    }
  }

  public clearAll(): void {
    for (const id of Array.from(this.props.keys())) {
      this.removeProp(id);
    }
  }

  public dispose(): void {
    this.disposed = true;
    this.clearAll();
  }
}
