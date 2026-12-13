import * as THREE from 'three';
import { evaluateRapidCameraTurn, RapidTurnEvaluation } from './turnBalanceMath';

export type CameraMode = 0 | 1 | 2; // 0 = First Person, 1 = Over-the-Shoulder, 2 = Front Third Person

export interface PlayerTelemetry {
  position: THREE.Vector3;
  yaw: number;
  pitch: number;
  localForward: number;
  localRight: number;
  moveSpeedNorm: number;
  hasMovementInput: boolean;
  isSprinting: boolean;
  grounded: boolean;
  landingDip: number;
  thirdPersonBlend: number;
  isFrontView: boolean;
  swingProgress: number;
  isSwinging: boolean;
  ragdollActive: boolean;
  confusionAmount: number;
}

export interface ThrowReleaseData {
  heldDuration: number;
  flickX: number;
  flickY: number;
}

export interface FirstPersonController {
  update: (dt: number) => void;
  getPosition: () => THREE.Vector3;
  getVelocity: (out: THREE.Vector3) => THREE.Vector3;
  getCameraMode: () => CameraMode;
  getTelemetry: () => PlayerTelemetry;
  consumeHighFallImpact: (outVel: THREE.Vector3) => number;
  consumeRapidTurnEvent: () => RapidTurnEvaluation | null;
  getThrowCharge: () => number;
  consumeThrowRelease: () => ThrowReleaseData | null;
  hasStandUpInput: () => boolean;
  setStandingUp: (active: boolean) => void;
  applyRagdollCamera: (
    dt: number,
    torsoPos: THREE.Vector3,
    headPos: THREE.Vector3,
    headQuat: THREE.Quaternion,
    obstacles: THREE.Object3D[],
  ) => void;
  applyStandUpCamera: (
    progress: number,
    headPos: THREE.Vector3,
    headQuat: THREE.Quaternion,
  ) => void;
  setInputBlocked: (blocked: boolean) => void;
  setExternalEyeDip: (dip: number) => void;
  setPosition: (x: number, y: number, z: number) => void;
  resetSpawn: (x: number, y: number, z: number) => void;
  applyImpulse: (vx: number, vy: number, vz: number) => void;
  addCameraShake: (trauma: number) => void;
  setConfusion: (durationSec: number) => void;
  setMedicalModifiers: (mods: {
    speedMultiplier: number;
    canJump: boolean;
    tremor: number;
    dizzy: number;
    isCrawling?: boolean;
    crawlSpeedMultiplier?: number;
  }) => void;
  setRagdoll: (active: boolean) => void;
  dispose: () => void;
}


export function createFirstPersonController(
  camera: THREE.PerspectiveCamera,
  domElement: HTMLElement,
  boundHalfSize: number,
): FirstPersonController {
  const EYE_HEIGHT = 1.62;
  const CAMERA_FORWARD_OFFSET = 0.16;
  const SHOULDER_HEIGHT = 1.48;
  const SHOULDER_RIGHT_OFFSET = 0.62;
  const SHOULDER_DISTANCE = 3.05;
  const FRONT_VIEW_HEIGHT = 1.35;
  const FRONT_VIEW_DISTANCE = 3.45;
  const BASE_FOV = 72;
  const SPRINT_FOV_BOOST = 9;
  const WALK_SPEED = 5.4;
  const SPRINT_SPEED = 9.2;
  // Minecraft Java vertical physics (20 TPS): 0.08 b/tick^2 -> -32.0 b/s^2, 0.98 drag/tick, ~1.252b jump height
  const JUMP_VELOCITY = 9.28;
  const GRAVITY = -32.0;
  const VERTICAL_DRAG_PER_TICK = 0.98;
  const TICK_DURATION = 0.05;
  const MOUSE_SENSITIVITY = 0.0021;
  const DRAG_SENSITIVITY = 0.0032;
  const PITCH_LIMIT = Math.PI * 0.45;
  const PLAYER_MARGIN = 0.7;
  const SWING_DURATION = 0.27;

  camera.rotation.order = 'YXZ';
  camera.near = 0.05;
  camera.updateProjectionMatrix();

  const position = new THREE.Vector3(0, 0, 10);
  const velocity = new THREE.Vector3(0, 0, 0);
  let verticalVel = 0;
  let grounded = true;
  let landingDip = 0;
  let inputBlocked = false;

  // F5 camera cycle: 0 = First Person -> 1 = Over-the-Shoulder -> 2 = Front Third Person
  let cameraMode: CameraMode = 0;
  let shoulderBlend = 0;

  let targetYaw = 0;
  let targetPitch = -0.05;
  let currentYaw = targetYaw;
  let currentPitch = targetPitch;

  let bobPhase = 0;
  let bobAmount = 0;
  let sprintBlend = 0;
  let currentFov = BASE_FOV;
  let externalEyeDip = 0;

  // M1 swing state
  let isSwinging = false;
  let swingElapsed = 0;
  let isPrimaryHeld = false;

  // Tactical FX states (shake, confusion, ragdoll, high fall)
  let shakeTrauma = 0;
  let shakeClock = 0;
  let confusionRemaining = 0;
  let confusionDuration = 1;
  let ragdollActive = false;
  let standingUpActive = false;
  let pendingFallImpactSpeed = 0;
  const pendingFallVelocity = new THREE.Vector3();

  // Medical modifiers
  let medSpeedMult = 1.0;
  let medCanJump = true;
  let medTremor = 0;
  let medDizzy = 0;
  let isCrawling = false;
  let crawlSpeedMultiplier = 1.0;
  let crawlCamBlend = 0;

  // Throw charging (Q hold) & mouse flick buffer
  const MAX_THROW_CHARGE_SEC = 1.5;
  let isChargingThrow = false;
  let qKeyDownAt = 0;
  let throwElapsed = 0;
  let pendingThrowRelease: ThrowReleaseData | null = null;
  const mouseFlickSamples: Array<{ time: number; dx: number; dy: number }> = [];

  // Rapid camera turn balance / neck-whip tracking (~95ms sliding window)
  const TURN_WINDOW_SEC = 0.095;
  const turnSamples: Array<{ time: number; rad: number }> = [];
  let rapidTurnCooldown = 0;
  let pendingRapidTurnEvent: RapidTurnEvaluation | null = null;

  // Scratch vectors (zero GC in loop)
  const _forward = new THREE.Vector3();
  const _right = new THREE.Vector3();
  const _wishDir = new THREE.Vector3();
  const _lookDir = new THREE.Vector3();
  const _fpPos = new THREE.Vector3();
  const _tpPos = new THREE.Vector3();
  const _ragdollCamTarget = new THREE.Vector3();
  const _ragdollCamDesired = new THREE.Vector3();
  const _ragdollRayDir = new THREE.Vector3();
  const _ragdollHeadFwd = new THREE.Vector3();
  const _ragdollHeadCamPos = new THREE.Vector3();
  const _ragdollShakeEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _ragdollShakeQuat = new THREE.Quaternion();
  const _standUpAimEuler = new THREE.Euler(0, 0, 0, 'YXZ');
  const _standUpAimQuat = new THREE.Quaternion();
  const _camRaycaster = new THREE.Raycaster();

  const keys: Record<string, boolean> = {};
  let isDragging = false;
  let activePointerId: number | null = null;
  let lastPointerX = 0;
  let lastPointerY = 0;

  const telemetry: PlayerTelemetry = {
    position,
    yaw: currentYaw,
    pitch: currentPitch,
    localForward: 0,
    localRight: 0,
    moveSpeedNorm: 0,
    hasMovementInput: false,
    isSprinting: false,
    grounded: true,
    landingDip: 0,
    thirdPersonBlend: 0,
    isFrontView: false,
    swingProgress: 0,
    isSwinging: false,
    ragdollActive: false,
    confusionAmount: 0,
  };

  const startSwing = () => {
    isSwinging = true;
    swingElapsed = 0;
  };

  const clearKeys = () => {
    for (const code of Object.keys(keys)) {
      keys[code] = false;
    }
    isDragging = false;
    isPrimaryHeld = false;
    activePointerId = null;
    turnSamples.length = 0;
  };

  const onKeyDown = (e: KeyboardEvent) => {
    if (e.code === 'F5') {
      e.preventDefault();
      if (!e.repeat && !inputBlocked) {
        cameraMode = ((cameraMode + 1) % 3) as CameraMode;
        if (cameraMode === 0) {
          shoulderBlend = 0;
        }
      }
      return;
    }

    if (inputBlocked) return;
    keys[e.code] = true;
    if (
      e.code === 'Space' ||
      e.code === 'ArrowUp' ||
      e.code === 'ArrowDown' ||
      e.code === 'ArrowLeft' ||
      e.code === 'ArrowRight'
    ) {
      e.preventDefault();
    }
    if (e.code === 'Space' && !e.repeat && grounded && !ragdollActive && !standingUpActive && medCanJump) {
      verticalVel = JUMP_VELOCITY;
      grounded = false;
      landingDip = 0;
    }
    if (e.code === 'KeyQ' && !e.repeat && !inputBlocked) {
      isChargingThrow = true;
      qKeyDownAt = performance.now();
    }
  };

  const onKeyUp = (e: KeyboardEvent) => {
    keys[e.code] = false;
    if (e.code === 'KeyQ' && isChargingThrow) {
      const now = performance.now();
      const held = (now - qKeyDownAt) / 1000;
      let sumDx = 0;
      let sumDy = 0;
      for (const s of mouseFlickSamples) {
        if (now - s.time <= 150) {
          sumDx += s.dx;
          sumDy += s.dy;
        }
      }
      pendingThrowRelease = {
        heldDuration: held,
        flickX: sumDx,
        flickY: sumDy,
      };
      isChargingThrow = false;
      qKeyDownAt = 0;
      throwElapsed = 0;
    }
  };

  const onVisibilityChange = () => {
    if (document.hidden) {
      clearKeys();
      isChargingThrow = false;
      qKeyDownAt = 0;
      throwElapsed = 0;
    }
  };

  const onMouseMove = (e: MouseEvent) => {
    if (inputBlocked) return;
    const now = performance.now();
    mouseFlickSamples.push({ time: now, dx: e.movementX, dy: e.movementY });
    while (mouseFlickSamples.length > 0 && now - mouseFlickSamples[0].time > 150) {
      mouseFlickSamples.shift();
    }

    if (document.pointerLockElement === domElement) {
      const dyaw = -e.movementX * MOUSE_SENSITIVITY;
      const nextPitch = THREE.MathUtils.clamp(
        targetPitch - e.movementY * MOUSE_SENSITIVITY,
        -PITCH_LIMIT,
        PITCH_LIMIT,
      );
      const dpitch = nextPitch - targetPitch;
      targetYaw += dyaw;
      targetPitch = nextPitch;
      const stepRad = Math.hypot(dyaw, dpitch);

      if (stepRad > 0.001) {
        turnSamples.push({ time: shakeClock, rad: stepRad });
      }
    }
  };

  const onPointerDown = (e: PointerEvent) => {
    if (inputBlocked) return;

    if (e.button === 0) {
      isPrimaryHeld = true;
      if (!isSwinging || swingElapsed > SWING_DURATION * 0.72) {
        startSwing();
      }
    }

    if (document.pointerLockElement !== domElement) {
      try {
        const lockPromise = domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
        if (lockPromise && typeof lockPromise.catch === 'function') {
          lockPromise.catch(() => {});
        }
      } catch {
        // Fallback drag look handles environments where pointer lock is unavailable
      }
      isDragging = true;
      activePointerId = e.pointerId;
      lastPointerX = e.clientX;
      lastPointerY = e.clientY;
    }
  };

  const onPointerMove = (e: PointerEvent) => {
    if (inputBlocked) return;
    if (document.pointerLockElement === domElement) return;
    if (!isDragging || e.pointerId !== activePointerId) return;

    const dx = e.clientX - lastPointerX;
    const dy = e.clientY - lastPointerY;
    lastPointerX = e.clientX;
    lastPointerY = e.clientY;

    const dyaw = -dx * DRAG_SENSITIVITY;
    const nextPitch = THREE.MathUtils.clamp(
      targetPitch - dy * DRAG_SENSITIVITY,
      -PITCH_LIMIT,
      PITCH_LIMIT,
    );
    const dpitch = nextPitch - targetPitch;
    targetYaw += dyaw;
    targetPitch = nextPitch;
    const stepRad = Math.hypot(dyaw, dpitch);
    if (stepRad > 0.001) {
      turnSamples.push({ time: shakeClock, rad: stepRad });
    }
  };

  const onPointerUp = (e: PointerEvent) => {
    if (e.button === 0) {
      isPrimaryHeld = false;
    }
    if (e.pointerId === activePointerId) {
      isDragging = false;
      activePointerId = null;
    }
  };

  window.addEventListener('keydown', onKeyDown);
  window.addEventListener('keyup', onKeyUp);
  window.addEventListener('blur', clearKeys);
  document.addEventListener('visibilitychange', onVisibilityChange);
  document.addEventListener('mousemove', onMouseMove);
  domElement.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('pointermove', onPointerMove);
  window.addEventListener('pointerup', onPointerUp);
  window.addEventListener('pointercancel', onPointerUp);

  const setInputBlocked = (blocked: boolean) => {
    inputBlocked = blocked;
    if (blocked) {
      clearKeys();
      if (document.pointerLockElement === domElement) {
        document.exitPointerLock?.();
      }
    }
  };

  const setExternalEyeDip = (dip: number) => {
    externalEyeDip = dip;
  };

  const update = (dt: number) => {
    shakeClock += dt;
    if (rapidTurnCooldown > 0) {
      rapidTurnCooldown = Math.max(0, rapidTurnCooldown - dt);
    }

    // Prune angular samples outside the sliding window and detect balance/neck whip
    while (turnSamples.length > 0 && shakeClock - turnSamples[0].time > TURN_WINDOW_SEC) {
      turnSamples.shift();
    }
    if (!inputBlocked && rapidTurnCooldown <= 0 && turnSamples.length > 0) {
      let sumRad = 0;
      for (let i = 0; i < turnSamples.length; i++) {
        sumRad += turnSamples[i].rad;
      }
      const peakRadSec = sumRad / TURN_WINDOW_SEC;
      const evalRes = evaluateRapidCameraTurn(peakRadSec, {
        standingUp: standingUpActive,
        ragdollActive,
        dizzyMultiplier: medDizzy,
      });
      if (evalRes.lostBalance) {
        pendingRapidTurnEvent = evalRes;
        rapidTurnCooldown = 1.15;
        turnSamples.length = 0;
      }
    }

    if (shakeTrauma > 0) {
      shakeTrauma = Math.max(0, shakeTrauma - dt * 2.1);
    }
    if (confusionRemaining > 0) {
      confusionRemaining = Math.max(0, confusionRemaining - dt);
    }
    const confusionFrac = confusionRemaining > 0 ? Math.min(1, confusionRemaining / Math.max(0.5, confusionDuration)) : 0;

    currentYaw = THREE.MathUtils.damp(currentYaw, targetYaw, 28, dt);
    currentPitch = THREE.MathUtils.damp(currentPitch, targetPitch, 28, dt);

    if (cameraMode === 1) {
      shoulderBlend = THREE.MathUtils.damp(shoulderBlend, 1, 14, dt);
    } else if (cameraMode === 0) {
      shoulderBlend = THREE.MathUtils.damp(shoulderBlend, 0, 14, dt);
    }

    if (isSwinging) {
      swingElapsed += dt;
      if (swingElapsed >= SWING_DURATION) {
        if (isPrimaryHeld && !inputBlocked && !ragdollActive) {
          swingElapsed -= SWING_DURATION;
        } else {
          isSwinging = false;
          swingElapsed = 0;
        }
      }
    }

    const sinY = Math.sin(currentYaw);
    const cosY = Math.cos(currentYaw);
    _forward.set(-sinY, 0, -cosY);
    _right.set(cosY, 0, -sinY);

    const moveLocked = inputBlocked || ragdollActive || standingUpActive;
    let moveZ = !moveLocked
      ? (keys['KeyW'] || keys['ArrowUp'] ? 1 : 0) - (keys['KeyS'] || keys['ArrowDown'] ? 1 : 0)
      : 0;
    let moveX = !moveLocked
      ? (keys['KeyD'] || keys['ArrowRight'] ? 1 : 0) - (keys['KeyA'] || keys['ArrowLeft'] ? 1 : 0)
      : 0;

    const effectiveDizzy = Math.max(confusionFrac, medDizzy * 0.72);
    if (effectiveDizzy > 0.12 && !ragdollActive && !standingUpActive) {
      // Disorient movement controls with gentle swaying drift during concussion / acoustic confusion
      const rawX = moveX;
      const rawZ = moveZ;
      const driftAngle = Math.sin(shakeClock * 2.8) * 0.85 * effectiveDizzy;
      const ca = Math.cos(driftAngle);
      const sa = Math.sin(driftAngle);
      moveX = rawX * ca - rawZ * sa + Math.sin(shakeClock * 4.1) * 0.3 * effectiveDizzy;
      moveZ = rawX * sa + rawZ * ca;
    }

    _wishDir.set(0, 0, 0);
    if (moveZ !== 0) _wishDir.addScaledVector(_forward, moveZ);
    if (moveX !== 0) _wishDir.addScaledVector(_right, moveX);

    const hasInput = !ragdollActive && !standingUpActive && _wishDir.lengthSq() > 0.01;
    if (_wishDir.lengthSq() > 1) {
      _wishDir.normalize();
    }

    if (isChargingThrow && !inputBlocked && !ragdollActive) {
      throwElapsed = Math.min(MAX_THROW_CHARGE_SEC, throwElapsed + dt);
    }
    const throwChargeNorm = isChargingThrow
      ? THREE.MathUtils.clamp(throwElapsed / MAX_THROW_CHARGE_SEC, 0, 1)
      : 0;

    const canSprint = medSpeedMult >= 0.72 && !isCrawling;
    const isSprinting = !moveLocked && canSprint && Boolean(keys['ShiftLeft'] || keys['ShiftRight']);
    // Synchronize crawl forward speed with arm pull phase so the character pulls forward cleanly per stroke
    const crawlPullPulse = isCrawling && hasInput
      ? 0.42 + 0.68 * Math.abs(Math.sin(bobPhase * 0.68))
      : 1.0;
    const targetSpeed = hasInput
      ? isCrawling
        ? 1.25 * crawlSpeedMultiplier * medSpeedMult * crawlPullPulse
        : (isSprinting ? SPRINT_SPEED : WALK_SPEED) * medSpeedMult
      : 0;
    if (ragdollActive || standingUpActive) {
      const ragdollDrag = grounded ? 7.5 : 0.7;
      velocity.x = THREE.MathUtils.damp(velocity.x, 0, ragdollDrag, dt);
      velocity.z = THREE.MathUtils.damp(velocity.z, 0, ragdollDrag, dt);
    } else if (grounded) {
      const accelLambda = hasInput ? (isCrawling ? 9.5 : 12) : 9.5;
      velocity.x = THREE.MathUtils.damp(velocity.x, _wishDir.x * targetSpeed, accelLambda, dt);
      velocity.z = THREE.MathUtils.damp(velocity.z, _wishDir.z * targetSpeed, accelLambda, dt);
    } else {
      // Preserve ballistic launch/knockback arcs while allowing subtle air steering
      if (hasInput) {
        velocity.x += _wishDir.x * targetSpeed * 2.1 * dt;
        velocity.z += _wishDir.z * targetSpeed * 2.1 * dt;
      }
      velocity.x = THREE.MathUtils.damp(velocity.x, 0, 0.85, dt);
      velocity.z = THREE.MathUtils.damp(velocity.z, 0, 0.85, dt);
    }

    position.x += velocity.x * dt;
    position.z += velocity.z * dt;

    const limit = boundHalfSize - PLAYER_MARGIN;
    if (position.x > limit) {
      position.x = limit;
      velocity.x = Math.min(0, velocity.x);
    } else if (position.x < -limit) {
      position.x = -limit;
      velocity.x = Math.max(0, velocity.x);
    }
    if (position.z > limit) {
      position.z = limit;
      velocity.z = Math.min(0, velocity.z);
    } else if (position.z < -limit) {
      position.z = -limit;
      velocity.z = Math.max(0, velocity.z);
    }

    if (!grounded && !ragdollActive) {
      const prevVerticalVel = verticalVel;
      verticalVel = (verticalVel + GRAVITY * dt) * Math.pow(VERTICAL_DRAG_PER_TICK, dt / TICK_DURATION);
      position.y += (prevVerticalVel + verticalVel) * 0.5 * dt;
      if (position.y <= 0) {
        const impactSpeed = Math.abs(prevVerticalVel);
        if (impactSpeed >= 7.5) {
          pendingFallImpactSpeed = impactSpeed;
          pendingFallVelocity.set(velocity.x, prevVerticalVel * 0.25, velocity.z);
        }
        landingDip = Math.min(0.085, Math.abs(verticalVel) * 0.009);
        position.y = 0;
        verticalVel = 0;
        grounded = true;
      }
    }
    if (!inputBlocked && !ragdollActive && !standingUpActive && grounded && keys['Space'] && medCanJump) {
      verticalVel = JUMP_VELOCITY;
      grounded = false;
      landingDip = 0;
    }
    landingDip = THREE.MathUtils.damp(landingDip, 0, 14, dt);

    const localForwardVel = velocity.dot(_forward);
    const localRightVel = velocity.dot(_right);
    const horizSpeed = Math.hypot(velocity.x, velocity.z);

    const rawSprintRatio = THREE.MathUtils.clamp(
      (horizSpeed - WALK_SPEED * 1.02) / (SPRINT_SPEED - WALK_SPEED),
      0,
      1,
    );
    sprintBlend = THREE.MathUtils.damp(
      sprintBlend,
      isSprinting && hasInput ? Math.max(rawSprintRatio, 0.25) : rawSprintRatio,
      rawSprintRatio > sprintBlend ? 9 : 6.5,
      dt,
    );

    const throwEase = 1 - Math.pow(1 - throwChargeNorm, 2);
    const targetFov = BASE_FOV + SPRINT_FOV_BOOST * sprintBlend - throwEase * 3.8;
    currentFov = THREE.MathUtils.damp(currentFov, targetFov, sprintBlend > 0.1 ? 8.5 : 8.0, dt);
    if (Math.abs(camera.fov - currentFov) > 0.01) {
      camera.fov = currentFov;
      camera.updateProjectionMatrix();
    }

    if (grounded && horizSpeed > 0.08) {
      bobPhase += dt * (isCrawling ? 3.8 + horizSpeed * 2.1 : 4.2 + horizSpeed * 1.15 + sprintBlend * 0.9);
    }
    const targetBob =
      grounded && horizSpeed > 0.08
        ? Math.min(1.22, horizSpeed / (isCrawling ? 1.0 : WALK_SPEED))
        : 0;
    bobAmount = THREE.MathUtils.damp(bobAmount, targetBob, 11, dt);

    const cosP = Math.cos(currentPitch);
    const sinP = Math.sin(currentPitch);
    _lookDir.set(-sinY * cosP, sinP, -cosY * cosP);

    crawlCamBlend = THREE.MathUtils.damp(crawlCamBlend, isCrawling ? 1 : 0, 9, dt);

    if (cameraMode === 2) {
      // Front-facing Third-Person POV: positioned in front of the player looking back at them
      const targetHeight = THREE.MathUtils.lerp(
        Math.max(0.55, FRONT_VIEW_HEIGHT - externalEyeDip * 0.82),
        0.34,
        crawlCamBlend,
      );
      const centerFwd = crawlCamBlend * 0.72;
      const cx = position.x + _forward.x * centerFwd;
      const cz = position.z + _forward.z * centerFwd;
      camera.position.set(
        cx + _lookDir.x * FRONT_VIEW_DISTANCE,
        Math.max(0.28, position.y + targetHeight + _lookDir.y * FRONT_VIEW_DISTANCE),
        cz + _lookDir.z * FRONT_VIEW_DISTANCE,
      );
      camera.lookAt(cx, position.y + targetHeight, cz);
    } else {
      const bobScale = 1 - shoulderBlend;
      const runAmp = 1 + sprintBlend * 0.22;
      const crawlHeaveY = crawlCamBlend * Math.abs(Math.sin(bobPhase * 0.68)) * 0.042 * bobAmount;
      const crawlRoll = crawlCamBlend * Math.sin(bobPhase * 0.68) * 0.04 * bobAmount;
      const bobOffsetY =
        (isCrawling ? crawlHeaveY : Math.sin(bobPhase * 2) * 0.02 * runAmp * bobAmount) * bobScale;
      const bobOffsetX = Math.cos(bobPhase) * 0.01 * runAmp * bobAmount * bobScale;
      const limpIntensity =
        !isCrawling && medSpeedMult < 0.92
          ? THREE.MathUtils.clamp((0.92 - medSpeedMult) * 2.2, 0, 1)
          : 0;
      const limpRoll = limpIntensity * Math.max(0, Math.sin(bobPhase)) * 0.022 * bobAmount * bobScale;
      const bobRoll =
        (isCrawling ? crawlRoll : Math.sin(bobPhase) * 0.0055 * sprintBlend * bobAmount) * bobScale + limpRoll;
      const bobPitch = -Math.abs(Math.sin(bobPhase)) * 0.003 * sprintBlend * bobAmount * bobScale;

      const forwardOffset = THREE.MathUtils.lerp(
        CAMERA_FORWARD_OFFSET + 0.11 * sprintBlend,
        1.48,
        crawlCamBlend,
      );
      const fpEyeY = THREE.MathUtils.lerp(
        EYE_HEIGHT - landingDip - externalEyeDip,
        0.36 + crawlHeaveY,
        crawlCamBlend,
      );
      _fpPos.set(
        THREE.MathUtils.clamp(
          position.x + _right.x * bobOffsetX + _forward.x * forwardOffset,
          -boundHalfSize + 0.24,
          boundHalfSize - 0.24,
        ),
        position.y + fpEyeY + bobOffsetY * (1 - crawlCamBlend),
        THREE.MathUtils.clamp(
          position.z + _right.z * bobOffsetX + _forward.z * forwardOffset,
          -boundHalfSize + 0.24,
          boundHalfSize - 0.24,
        ),
      );

      const shoulderTargetH = THREE.MathUtils.lerp(
        Math.max(0.75, SHOULDER_HEIGHT - externalEyeDip * 0.75),
        0.72,
        crawlCamBlend,
      );
      const tpCenterFwd = crawlCamBlend * 0.65;
      const tpDist = THREE.MathUtils.lerp(SHOULDER_DISTANCE, 2.65, crawlCamBlend);
      _tpPos.set(
        position.x + _forward.x * tpCenterFwd + _right.x * SHOULDER_RIGHT_OFFSET - _lookDir.x * tpDist,
        Math.max(
          0.26,
          position.y + shoulderTargetH - landingDip * 0.4 - _lookDir.y * tpDist,
        ),
        position.z + _forward.z * tpCenterFwd + _right.z * SHOULDER_RIGHT_OFFSET - _lookDir.z * tpDist,
      );

      const shakeMag = shakeTrauma * shakeTrauma;
      const shakeYaw = Math.sin(shakeClock * 47.0) * 0.042 * shakeMag;
      const shakePitch = Math.cos(shakeClock * 53.0) * 0.038 * shakeMag;
      const shakeRoll = Math.sin(shakeClock * 39.0) * 0.055 * shakeMag;

      const painTremorPitch = (Math.sin(shakeClock * 17.3) * 0.0045 + Math.cos(shakeClock * 23.1) * 0.003) * medTremor;
      const painTremorYaw = Math.sin(shakeClock * 19.7) * 0.004 * medTremor;
      const painTremorRoll = Math.cos(shakeClock * 15.1) * 0.0055 * medTremor;

      const dizzyScale = Math.max(confusionFrac, medDizzy * 0.85);
      const dizzyRoll = Math.sin(shakeClock * 2.4) * 0.068 * dizzyScale;
      const dizzyPitch = Math.cos(shakeClock * 3.1) * 0.024 * dizzyScale;

      const throwRecoilPitch = throwEase * 0.028;
      const throwRecoilRoll = -throwEase * 0.018;

      if (!ragdollActive) {
        camera.position.lerpVectors(_fpPos, _tpPos, shoulderBlend);
        camera.rotation.y = currentYaw + shakeYaw + painTremorYaw;
        camera.rotation.x = currentPitch + bobPitch + shakePitch + dizzyPitch + painTremorPitch + throwRecoilPitch;
        camera.rotation.z = bobRoll + shakeRoll + dizzyRoll + painTremorRoll + throwRecoilRoll;
      }
    }

    const effectiveTpBlend = cameraMode === 2 ? 1 : shoulderBlend;

    telemetry.yaw = currentYaw;
    telemetry.pitch = currentPitch;
    telemetry.localForward = localForwardVel / WALK_SPEED;
    telemetry.localRight = localRightVel / WALK_SPEED;
    telemetry.moveSpeedNorm = horizSpeed / WALK_SPEED;
    telemetry.hasMovementInput = hasInput || !grounded;
    telemetry.isSprinting = isSprinting && hasInput;
    telemetry.grounded = grounded;
    telemetry.landingDip = landingDip;
    telemetry.thirdPersonBlend = effectiveTpBlend;
    telemetry.isFrontView = cameraMode === 2 && !ragdollActive;
    telemetry.isSwinging = isSwinging;
    telemetry.swingProgress = isSwinging ? THREE.MathUtils.clamp(swingElapsed / SWING_DURATION, 0, 1) : 0;
    telemetry.ragdollActive = ragdollActive;
    telemetry.confusionAmount = Math.max(confusionFrac, medDizzy * 0.8);
  };

  const applyRagdollCamera = (
    dt: number,
    torsoPos: THREE.Vector3,
    headPos: THREE.Vector3,
    headQuat: THREE.Quaternion,
    obstacles: THREE.Object3D[],
  ) => {
    if (!ragdollActive) return;

    const confusionFrac =
      confusionRemaining > 0 ? Math.min(1, confusionRemaining / Math.max(0.5, confusionDuration)) : 0;
    const shakeMag = shakeTrauma * shakeTrauma;
    const shakePitch = Math.cos(shakeClock * 53.0) * 0.038 * shakeMag;
    const shakeYaw = Math.sin(shakeClock * 47.0) * 0.042 * shakeMag;
    const shakeRoll = Math.sin(shakeClock * 39.0) * 0.055 * shakeMag + Math.sin(shakeClock * 2.6) * 0.06 * confusionFrac;

    if (cameraMode === 0) {
      // First Person: follow head rigid body position & natural tumble rotation
      _ragdollHeadFwd.set(0, 0.04, -0.14).applyQuaternion(headQuat);
      _ragdollHeadCamPos.copy(headPos).add(_ragdollHeadFwd);
      _ragdollHeadCamPos.y = Math.max(0.15, _ragdollHeadCamPos.y);
      _ragdollHeadCamPos.x = THREE.MathUtils.clamp(_ragdollHeadCamPos.x, -boundHalfSize + 0.2, boundHalfSize - 0.2);
      _ragdollHeadCamPos.z = THREE.MathUtils.clamp(_ragdollHeadCamPos.z, -boundHalfSize + 0.2, boundHalfSize - 0.2);

      camera.position.lerp(_ragdollHeadCamPos, 1 - Math.exp(-26 * dt));
      _ragdollShakeEuler.set(shakePitch, shakeYaw, shakeRoll);
      _ragdollShakeQuat.setFromEuler(_ragdollShakeEuler);
      camera.quaternion.copy(headQuat).multiply(_ragdollShakeQuat);
    } else {
      // Third / Second Person: follow torso smoothly with wall & obstacle collision avoidance
      _ragdollCamTarget.copy(torsoPos);
      _ragdollCamTarget.y = Math.max(0.28, _ragdollCamTarget.y + 0.12);

      const sinY = Math.sin(currentYaw);
      const cosY = Math.cos(currentYaw);
      const cosP = Math.cos(currentPitch);
      const sinP = Math.sin(currentPitch);
      _lookDir.set(-sinY * cosP, sinP, -cosY * cosP);

      const dist = cameraMode === 2 ? FRONT_VIEW_DISTANCE : SHOULDER_DISTANCE + 0.35;
      const sign = cameraMode === 2 ? 1 : -1;
      _ragdollCamDesired.set(
        _ragdollCamTarget.x + _lookDir.x * dist * sign,
        _ragdollCamTarget.y + Math.max(-0.15, _lookDir.y * dist * sign + 0.45),
        _ragdollCamTarget.z + _lookDir.z * dist * sign,
      );

      // Raycast from torso to desired camera position against placed/map obstacles
      _ragdollRayDir.copy(_ragdollCamDesired).sub(_ragdollCamTarget);
      const desiredLen = _ragdollRayDir.length();
      if (desiredLen > 0.05 && obstacles.length > 0) {
        _ragdollRayDir.divideScalar(desiredLen);
        _camRaycaster.set(_ragdollCamTarget, _ragdollRayDir);
        _camRaycaster.far = desiredLen;
        const hits = _camRaycaster.intersectObjects(obstacles, true);
        if (hits.length > 0 && hits[0].distance > 0.35) {
          _ragdollCamDesired.copy(_ragdollCamTarget).addScaledVector(_ragdollRayDir, hits[0].distance - 0.25);
        }
      }

      // Clamp against ground and perimeter walls
      _ragdollCamDesired.y = Math.max(0.32, _ragdollCamDesired.y);
      _ragdollCamDesired.x = THREE.MathUtils.clamp(_ragdollCamDesired.x, -boundHalfSize + 0.35, boundHalfSize - 0.35);
      _ragdollCamDesired.z = THREE.MathUtils.clamp(_ragdollCamDesired.z, -boundHalfSize + 0.35, boundHalfSize - 0.35);

      camera.position.lerp(_ragdollCamDesired, 1 - Math.exp(-12 * dt));
      camera.lookAt(_ragdollCamTarget);
      if (shakeMag > 0.001 || confusionFrac > 0.01) {
        camera.rotateZ(shakeRoll);
        camera.rotateX(shakePitch);
      }
    }
  };

  const applyStandUpCamera = (
    progress: number,
    headPos: THREE.Vector3,
    headQuat: THREE.Quaternion,
  ) => {
    if (ragdollActive || cameraMode !== 0) return;

    const smoothP = THREE.MathUtils.clamp(progress, 0, 1);
    const eased = smoothP * smoothP * (3 - 2 * smoothP);

    _ragdollHeadFwd.set(0, 0.04, -0.14).applyQuaternion(headQuat);
    _ragdollHeadCamPos.copy(headPos).add(_ragdollHeadFwd);
    _ragdollHeadCamPos.y = Math.max(0.15, _ragdollHeadCamPos.y);

    camera.position.lerpVectors(_ragdollHeadCamPos, _fpPos, eased);

    _standUpAimEuler.set(currentPitch, currentYaw, 0, 'YXZ');
    _standUpAimQuat.setFromEuler(_standUpAimEuler);
    camera.quaternion.copy(headQuat).slerp(_standUpAimQuat, eased);
  };

  const setPosition = (x: number, y: number, z: number) => {
    position.set(x, y, z);
    velocity.set(0, 0, 0);
    verticalVel = 0;
    grounded = true;
  };

  const getVelocity = (out: THREE.Vector3) => {
    return out.set(velocity.x, verticalVel, velocity.z);
  };

  const consumeHighFallImpact = (outVel: THREE.Vector3) => {
    const spd = pendingFallImpactSpeed;
    if (spd > 0) {
      outVel.copy(pendingFallVelocity);
      pendingFallImpactSpeed = 0;
    }
    return spd;
  };

  const consumeRapidTurnEvent = (): RapidTurnEvaluation | null => {
    const ev = pendingRapidTurnEvent;
    pendingRapidTurnEvent = null;
    return ev;
  };

  const getThrowCharge = (): number => {
    if (!isChargingThrow) return 0;
    return THREE.MathUtils.clamp(throwElapsed / MAX_THROW_CHARGE_SEC, 0, 1);
  };

  const consumeThrowRelease = (): ThrowReleaseData | null => {
    const data = pendingThrowRelease;
    pendingThrowRelease = null;
    return data;
  };

  const applyImpulse = (vx: number, vy: number, vz: number) => {
    velocity.x += vx;
    velocity.z += vz;
    if (vy > 0.15) {
      verticalVel = Math.max(verticalVel, 0) + vy;
      grounded = false;
      landingDip = 0;
    } else if (vy < -0.1) {
      verticalVel += vy;
    }
  };

  const addCameraShake = (trauma: number) => {
    shakeTrauma = Math.min(1.0, shakeTrauma + Math.max(0, trauma));
  };

  const setConfusion = (durationSec: number) => {
    confusionDuration = Math.max(confusionDuration, durationSec);
    confusionRemaining = Math.max(confusionRemaining, durationSec);
  };

  const setMedicalModifiers = (mods: {
    speedMultiplier: number;
    canJump: boolean;
    tremor: number;
    dizzy: number;
    isCrawling?: boolean;
    crawlSpeedMultiplier?: number;
  }) => {
    medSpeedMult = mods.speedMultiplier;
    medCanJump = mods.canJump;
    medTremor = mods.tremor;
    medDizzy = mods.dizzy;
    isCrawling = Boolean(mods.isCrawling);
    crawlSpeedMultiplier = mods.crawlSpeedMultiplier ?? 1.0;
  };

  const setRagdoll = (active: boolean) => {
    ragdollActive = active;
    if (active) {
      standingUpActive = false;
    } else {
      if (cameraMode === 0) shoulderBlend = 0;
      else if (cameraMode === 1) shoulderBlend = 1;
    }
  };

  const setStandingUp = (active: boolean) => {
    standingUpActive = active;
  };

  const hasStandUpInput = () => {
    if (inputBlocked) return false;
    return Boolean(
      keys['Space'] ||
        keys['KeyW'] ||
        keys['KeyA'] ||
        keys['KeyS'] ||
        keys['KeyD'] ||
        keys['ArrowUp'] ||
        keys['ArrowDown'] ||
        keys['ArrowLeft'] ||
        keys['ArrowRight'],
    );
  };

  const resetSpawn = (x: number, y: number, z: number) => {
    clearKeys();
    position.set(x, y, z);
    velocity.set(0, 0, 0);
    verticalVel = 0;
    grounded = true;
    landingDip = 0;
    pendingFallImpactSpeed = 0;
    cameraMode = 0;
    shoulderBlend = 0;
    ragdollActive = false;
    standingUpActive = false;
    shakeTrauma = 0;
    confusionRemaining = 0;
    turnSamples.length = 0;
    rapidTurnCooldown = 0;
    pendingRapidTurnEvent = null;
    targetYaw = 0;
    targetPitch = -0.05;
    currentYaw = 0;
    currentPitch = -0.05;
    bobPhase = 0;
    bobAmount = 0;
    sprintBlend = 0;
    currentFov = BASE_FOV;
    camera.fov = BASE_FOV;
    camera.updateProjectionMatrix();
    isSwinging = false;
    swingElapsed = 0;
    update(0.016);
  };

  update(0.016);

  return {
    update,
    getPosition: () => position,
    getVelocity,
    getCameraMode: () => cameraMode,
    getTelemetry: () => telemetry,
    consumeHighFallImpact,
    consumeRapidTurnEvent,
    getThrowCharge,
    consumeThrowRelease,
    hasStandUpInput,
    setStandingUp,
    applyRagdollCamera,
    applyStandUpCamera,
    setInputBlocked,
    setExternalEyeDip,
    setPosition,
    resetSpawn,
    applyImpulse,
    addCameraShake,
    setConfusion,
    setMedicalModifiers,
    setRagdoll,
    dispose: () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', clearKeys);
      document.removeEventListener('visibilitychange', onVisibilityChange);
      document.removeEventListener('mousemove', onMouseMove);
      domElement.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerUp);
      if (document.pointerLockElement === domElement) {
        document.exitPointerLock?.();
      }
    },
  };
}
