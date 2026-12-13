import * as THREE from 'three';

export const TICKS_PER_SECOND = 20;

export type EasingName =
  | 'LINEAR'
  | 'CONSTANT'
  | 'INSINE'
  | 'OUTSINE'
  | 'INOUTSINE'
  | 'INQUAD'
  | 'OUTQUAD'
  | 'INOUTQUAD'
  | 'INCUBIC'
  | 'OUTCUBIC'
  | 'INOUTCUBIC'
  | 'INQUART'
  | 'OUTQUART'
  | 'INOUTQUART'
  | 'INQUINT'
  | 'OUTQUINT'
  | 'INOUTQUINT'
  | 'INEXPO'
  | 'OUTEXPO'
  | 'INOUTEXPO'
  | 'INCIRC'
  | 'OUTCIRC'
  | 'INOUTCIRC'
  | 'INBACK'
  | 'OUTBACK'
  | 'INOUTBACK'
  | 'INELASTIC'
  | 'OUTELASTIC'
  | 'INOUTELASTIC'
  | 'INBOUNCE'
  | 'OUTBOUNCE'
  | 'INOUTBOUNCE';

export interface AxisKeyframe {
  tick: number;
  value: number;
  easing: EasingName;
  easingArg?: number | null;
}

export interface PartTracks {
  x: AxisKeyframe[];
  y: AxisKeyframe[];
  z: AxisKeyframe[];
  pitch: AxisKeyframe[];
  yaw: AxisKeyframe[];
  roll: AxisKeyframe[];
}

export type EmotePartName =
  | 'head'
  | 'torso'
  | 'rightArm'
  | 'leftArm'
  | 'rightLeg'
  | 'leftLeg'
  | 'body';

export type PartTrackMap = Partial<Record<EmotePartName, PartTracks>>;

export interface BodyKeyframe {
  t: number; // normalized 0..1
  bodyY: number; // meters relative to standing
  bodyYaw: number; // radians twist/spin of bodyGroup
  upperX: number;
  upperY: number;
  upperZ: number;
  headX: number;
  headY: number;
  headZ: number;
  rightArmX: number;
  rightArmY: number;
  rightArmZ: number;
  leftArmX: number;
  leftArmY: number;
  leftArmZ: number;
  rightLegX: number;
  rightLegY: number;
  rightLegZ: number;
  leftLegX: number;
  leftLegY: number;
  leftLegZ: number;
}

/**
 * Unified internal animation representation used by both .emotecraft binary,
 * Emotecraft .json, and built-in presets.
 */
export interface AnimationClip {
  id: string;
  name: string;
  author: string;
  description?: string;
  source: 'builtin' | 'emotecraft' | 'json';
  isLoop: boolean;
  beginTick: number;
  endTick: number;
  returnTick: number;
  stopTick: number;
  easeBefore: boolean;
  duration: number; // seconds per full cycle
  parts?: PartTrackMap;
  keyframes?: BodyKeyframe[];
}

export interface SampledEmotePose {
  isEmotecraft: boolean;
  hasHeadPose: boolean;
  bodyX: number;
  bodyY: number;
  bodyZ: number;
  bodyPitch: number;
  bodyYaw: number;
  bodyRoll: number;
  torsoX: number;
  torsoY: number;
  torsoZ: number;
  upperX: number;
  upperY: number;
  upperZ: number;
  headPosX: number;
  headPosY: number;
  headPosZ: number;
  headX: number;
  headY: number;
  headZ: number;
  rightArmPosX: number;
  rightArmPosY: number;
  rightArmPosZ: number;
  rightArmX: number;
  rightArmY: number;
  rightArmZ: number;
  leftArmPosX: number;
  leftArmPosY: number;
  leftArmPosZ: number;
  leftArmX: number;
  leftArmY: number;
  leftArmZ: number;
  rightLegPosX: number;
  rightLegPosY: number;
  rightLegPosZ: number;
  rightLegX: number;
  rightLegY: number;
  rightLegZ: number;
  leftLegPosX: number;
  leftLegPosY: number;
  leftLegPosZ: number;
  leftLegX: number;
  leftLegY: number;
  leftLegZ: number;
}

const PX = 1.8 / 32;

export function createNeutralKeyframe(t = 0): BodyKeyframe {
  return {
    t,
    bodyY: 0,
    bodyYaw: 0,
    upperX: 0,
    upperY: 0,
    upperZ: 0,
    headX: 0,
    headY: 0,
    headZ: 0,
    rightArmX: 0,
    rightArmY: 0,
    rightArmZ: 0.045,
    leftArmX: 0,
    leftArmY: 0,
    leftArmZ: -0.045,
    rightLegX: 0,
    rightLegY: 0,
    rightLegZ: 0,
    leftLegX: 0,
    leftLegY: 0,
    leftLegZ: 0,
  };
}

export function createNeutralEmotePose(): SampledEmotePose {
  return {
    isEmotecraft: false,
    hasHeadPose: false,
    bodyX: 0,
    bodyY: 0,
    bodyZ: 0,
    bodyPitch: 0,
    bodyYaw: 0,
    bodyRoll: 0,
    torsoX: 0,
    torsoY: 0,
    torsoZ: 0,
    upperX: 0,
    upperY: 0,
    upperZ: 0,
    headPosX: 0,
    headPosY: 0,
    headPosZ: 0,
    headX: 0,
    headY: 0,
    headZ: 0,
    rightArmPosX: 0,
    rightArmPosY: 0,
    rightArmPosZ: 0,
    rightArmX: 0,
    rightArmY: 0,
    rightArmZ: 0.045,
    leftArmPosX: 0,
    leftArmPosY: 0,
    leftArmPosZ: 0,
    leftArmX: 0,
    leftArmY: 0,
    leftArmZ: -0.045,
    rightLegPosX: 0,
    rightLegPosY: 0,
    rightLegPosZ: 0,
    rightLegX: 0,
    rightLegY: 0,
    rightLegZ: 0,
    leftLegPosX: 0,
    leftLegPosY: 0,
    leftLegPosZ: 0,
    leftLegX: 0,
    leftLegY: 0,
    leftLegZ: 0,
  };
}

function easeOutBounce(x: number): number {
  const n1 = 7.5625;
  const d1 = 2.75;
  if (x < 1 / d1) {
    return n1 * x * x;
  }
  if (x < 2 / d1) {
    const t = x - 1.5 / d1;
    return n1 * t * t + 0.75;
  }
  if (x < 2.5 / d1) {
    const t = x - 2.25 / d1;
    return n1 * t * t + 0.9375;
  }
  const t = x - 2.625 / d1;
  return n1 * t * t + 0.984375;
}

export function evaluateEasing(
  easing: EasingName,
  rawT: number,
  easingArg?: number | null,
): number {
  const t = THREE.MathUtils.clamp(rawT, 0, 1);
  if (easing === 'CONSTANT') return t >= 1 ? 1 : 0;
  if (easing === 'LINEAR') return t;

  switch (easing) {
    case 'INSINE':
      return 1 - Math.cos((t * Math.PI) / 2);
    case 'OUTSINE':
      return Math.sin((t * Math.PI) / 2);
    case 'INOUTSINE':
      return -(Math.cos(Math.PI * t) - 1) / 2;

    case 'INQUAD':
      return t * t;
    case 'OUTQUAD':
      return 1 - (1 - t) * (1 - t);
    case 'INOUTQUAD':
      return t < 0.5 ? 2 * t * t : 1 - Math.pow(-2 * t + 2, 2) / 2;

    case 'INCUBIC':
      return t * t * t;
    case 'OUTCUBIC':
      return 1 - Math.pow(1 - t, 3);
    case 'INOUTCUBIC':
      return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;

    case 'INQUART':
      return t * t * t * t;
    case 'OUTQUART':
      return 1 - Math.pow(1 - t, 4);
    case 'INOUTQUART':
      return t < 0.5 ? 8 * Math.pow(t, 4) : 1 - Math.pow(-2 * t + 2, 4) / 2;

    case 'INQUINT':
      return t * t * t * t * t;
    case 'OUTQUINT':
      return 1 - Math.pow(1 - t, 5);
    case 'INOUTQUINT':
      return t < 0.5 ? 16 * Math.pow(t, 5) : 1 - Math.pow(-2 * t + 2, 5) / 2;

    case 'INEXPO':
      return t <= 0 ? 0 : Math.pow(2, 10 * t - 10);
    case 'OUTEXPO':
      return t >= 1 ? 1 : 1 - Math.pow(2, -10 * t);
    case 'INOUTEXPO':
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      return t < 0.5
        ? Math.pow(2, 20 * t - 10) / 2
        : (2 - Math.pow(2, -20 * t + 10)) / 2;

    case 'INCIRC':
      return 1 - Math.sqrt(Math.max(0, 1 - t * t));
    case 'OUTCIRC':
      return Math.sqrt(Math.max(0, 1 - Math.pow(t - 1, 2)));
    case 'INOUTCIRC':
      return t < 0.5
        ? (1 - Math.sqrt(Math.max(0, 1 - Math.pow(2 * t, 2)))) / 2
        : (Math.sqrt(Math.max(0, 1 - Math.pow(-2 * t + 2, 2))) + 1) / 2;

    case 'INBACK': {
      const c1 = easingArg ?? 1.70158;
      const c3 = c1 + 1;
      return c3 * t * t * t - c1 * t * t;
    }
    case 'OUTBACK': {
      const c1 = easingArg ?? 1.70158;
      const c3 = c1 + 1;
      return 1 + c3 * Math.pow(t - 1, 3) + c1 * Math.pow(t - 1, 2);
    }
    case 'INOUTBACK': {
      const c1 = easingArg ?? 1.70158;
      const c2 = c1 * 1.525;
      return t < 0.5
        ? (Math.pow(2 * t, 2) * ((c2 + 1) * 2 * t - c2)) / 2
        : (Math.pow(2 * t - 2, 2) * ((c2 + 1) * (t * 2 - 2) + c2) + 2) / 2;
    }

    case 'INELASTIC': {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      const c4 = (2 * Math.PI) / 3;
      return -Math.pow(2, 10 * t - 10) * Math.sin((t * 10 - 10.75) * c4);
    }
    case 'OUTELASTIC': {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      const c4 = (2 * Math.PI) / 3;
      return Math.pow(2, -10 * t) * Math.sin((t * 10 - 0.75) * c4) + 1;
    }
    case 'INOUTELASTIC': {
      if (t <= 0) return 0;
      if (t >= 1) return 1;
      const c5 = (2 * Math.PI) / 4.5;
      return t < 0.5
        ? -(Math.pow(2, 20 * t - 10) * Math.sin((20 * t - 11.125) * c5)) / 2
        : (Math.pow(2, -20 * t + 10) * Math.sin((20 * t - 11.125) * c5)) / 2 + 1;
    }

    case 'INBOUNCE':
      return 1 - easeOutBounce(1 - t);
    case 'OUTBOUNCE':
      return easeOutBounce(t);
    case 'INOUTBOUNCE':
      return t < 0.5
        ? (1 - easeOutBounce(1 - 2 * t)) / 2
        : (1 + easeOutBounce(2 * t - 1)) / 2;

    default:
      return t;
  }
}

function sampleAxisTrack(
  track: AxisKeyframe[] | undefined,
  tick: number,
  defaultValue: number,
  holdFirstBeforeStart: boolean,
): number {
  if (!track || track.length === 0) return defaultValue;

  const first = track[0];
  if (tick <= first.tick) {
    if (first.tick <= 0 || holdFirstBeforeStart) {
      return first.value;
    }
    const localT = tick / first.tick;
    const eased = evaluateEasing(first.easing, localT, first.easingArg);
    return THREE.MathUtils.lerp(defaultValue, first.value, eased);
  }

  const last = track[track.length - 1];
  if (tick >= last.tick) {
    return last.value;
  }

  for (let i = 0; i < track.length - 1; i++) {
    const a = track[i];
    const b = track[i + 1];
    if (tick >= a.tick && tick <= b.tick) {
      const span = b.tick - a.tick;
      if (span <= 1e-6) return b.value;
      const localT = (tick - a.tick) / span;
      const eased = evaluateEasing(b.easing, localT, b.easingArg);
      return THREE.MathUtils.lerp(a.value, b.value, eased);
    }
  }

  return last.value;
}

function sampleEmotecraftTracks(
  clip: AnimationClip,
  timeSec: number,
  loop: boolean,
): SampledEmotePose {
  const beginTick = Math.max(0, clip.beginTick);
  const endTick = Math.max(beginTick + 1, clip.endTick);
  const returnTick = THREE.MathUtils.clamp(clip.returnTick, 0, endTick - 1);
  const stopTick = Math.max(endTick + 3, clip.stopTick);

  const rawTick = beginTick + Math.max(0, timeSec) * TICKS_PER_SECOND;
  let evalTick = rawTick;
  let returnBlend = 1;

  if (loop) {
    if (rawTick >= endTick) {
      const loopLen = Math.max(1, endTick - returnTick);
      evalTick = returnTick + ((rawTick - returnTick) % loopLen);
    }
  } else if (rawTick > endTick) {
    evalTick = endTick;
    const stopSpan = Math.max(1, stopTick - endTick);
    const outProgress = THREE.MathUtils.clamp((rawTick - endTick) / stopSpan, 0, 1);
    returnBlend = 1 - evaluateEasing('INOUTSINE', outProgress);
  }

  const parts = clip.parts ?? {};
  const holdFirst = clip.easeBefore;

  const evalPart = (
    partName: EmotePartName,
    defPitch = 0,
    defYaw = 0,
    defRoll = 0,
  ) => {
    const t = parts[partName];
    return {
      x: sampleAxisTrack(t?.x, evalTick, 0, holdFirst) * returnBlend,
      y: sampleAxisTrack(t?.y, evalTick, 0, holdFirst) * returnBlend,
      z: sampleAxisTrack(t?.z, evalTick, 0, holdFirst) * returnBlend,
      pitch: sampleAxisTrack(t?.pitch, evalTick, defPitch, holdFirst) * returnBlend,
      yaw: sampleAxisTrack(t?.yaw, evalTick, defYaw, holdFirst) * returnBlend,
      roll: sampleAxisTrack(t?.roll, evalTick, defRoll, holdFirst) * returnBlend,
    };
  };

  // Evaluate in Minecraft/Emotecraft coordinate values (positions in MC pixels,
  // rotations in radians) and map to Three.js Steve pivot convention:
  // - Head / Torso / Arms / Legs:
  //   posX -> -mcX * PX, posY -> -mcY * PX, posZ -> +mcZ * PX
  //   rotX -> -mcPitch,  rotY -> -mcYaw,    rotZ -> +mcRoll
  // - Whole-body ("body", stored in blocks -> * 16 px):
  //   posX -> -mcX * PX, posY -> +mcY * PX (Y-up in Emotecraft body), posZ -> +mcZ * PX
  //   rotX -> +mcPitch,  rotY -> +mcYaw,    rotZ -> +mcRoll
  const body = evalPart('body');
  const torso = evalPart('torso');
  const head = evalPart('head');
  const rightArm = evalPart('rightArm');
  const leftArm = evalPart('leftArm');
  const rightLeg = evalPart('rightLeg');
  const leftLeg = evalPart('leftLeg');

  const neutralRightArmZ = 0.045 * (1 - returnBlend);
  const neutralLeftArmZ = -0.045 * (1 - returnBlend);
  const hasRightArmRoll = (parts.rightArm?.roll?.length ?? 0) > 0;
  const hasLeftArmRoll = (parts.leftArm?.roll?.length ?? 0) > 0;

  const headTrack = parts.head;
  const hasHeadPose = Boolean(
    headTrack &&
      (headTrack.pitch.length > 0 || headTrack.yaw.length > 0 || headTrack.roll.length > 0),
  );

  return {
    isEmotecraft: true,
    hasHeadPose,
    bodyX: -body.x * PX,
    bodyY: body.y * PX,
    bodyZ: body.z * PX,
    bodyPitch: body.pitch,
    bodyYaw: body.yaw,
    bodyRoll: body.roll,
    torsoX: -torso.x * PX,
    torsoY: -torso.y * PX,
    torsoZ: torso.z * PX,
    upperX: -torso.pitch,
    upperY: -torso.yaw,
    upperZ: torso.roll,
    headPosX: -head.x * PX,
    headPosY: -head.y * PX,
    headPosZ: head.z * PX,
    headX: -head.pitch,
    headY: -head.yaw,
    headZ: head.roll,
    rightArmPosX: -rightArm.x * PX,
    rightArmPosY: -rightArm.y * PX,
    rightArmPosZ: rightArm.z * PX,
    rightArmX: -rightArm.pitch,
    rightArmY: -rightArm.yaw,
    rightArmZ: hasRightArmRoll ? rightArm.roll + neutralRightArmZ : 0.045,
    leftArmPosX: -leftArm.x * PX,
    leftArmPosY: -leftArm.y * PX,
    leftArmPosZ: leftArm.z * PX,
    leftArmX: -leftArm.pitch,
    leftArmY: -leftArm.yaw,
    leftArmZ: hasLeftArmRoll ? leftArm.roll + neutralLeftArmZ : -0.045,
    rightLegPosX: -rightLeg.x * PX,
    rightLegPosY: -rightLeg.y * PX,
    rightLegPosZ: rightLeg.z * PX,
    rightLegX: -rightLeg.pitch,
    rightLegY: -rightLeg.yaw,
    rightLegZ: rightLeg.roll,
    leftLegPosX: -leftLeg.x * PX,
    leftLegPosY: -leftLeg.y * PX,
    leftLegPosZ: leftLeg.z * PX,
    leftLegX: -leftLeg.pitch,
    leftLegY: -leftLeg.yaw,
    leftLegZ: leftLeg.roll,
  };
}

function smoothstep01(x: number): number {
  const c = THREE.MathUtils.clamp(x, 0, 1);
  return c * c * (3 - 2 * c);
}

export function sampleAnimationClip(
  clip: AnimationClip,
  timeSec: number,
  loop: boolean,
): SampledEmotePose {
  if (clip.parts) {
    return sampleEmotecraftTracks(clip, timeSec, loop);
  }

  const frames = clip.keyframes ?? [];
  const base = createNeutralEmotePose();
  if (frames.length === 0) return base;

  let kf: BodyKeyframe;
  if (frames.length === 1) {
    kf = frames[0];
  } else {
    const dur = Math.max(0.2, clip.duration);
    const rawNorm = timeSec / dur;
    const norm = loop ? ((rawNorm % 1) + 1) % 1 : THREE.MathUtils.clamp(rawNorm, 0, 1);

    let a = frames[0];
    let b = frames[frames.length - 1];
    for (let i = 0; i < frames.length - 1; i++) {
      if (norm >= frames[i].t && norm <= frames[i + 1].t) {
        a = frames[i];
        b = frames[i + 1];
        break;
      }
    }

    const span = b.t - a.t;
    const alpha = span > 1e-5 ? smoothstep01((norm - a.t) / span) : 0;
    const lerp = THREE.MathUtils.lerp;

    kf = {
      t: norm,
      bodyY: lerp(a.bodyY, b.bodyY, alpha),
      bodyYaw: lerp(a.bodyYaw, b.bodyYaw, alpha),
      upperX: lerp(a.upperX, b.upperX, alpha),
      upperY: lerp(a.upperY, b.upperY, alpha),
      upperZ: lerp(a.upperZ, b.upperZ, alpha),
      headX: lerp(a.headX, b.headX, alpha),
      headY: lerp(a.headY, b.headY, alpha),
      headZ: lerp(a.headZ, b.headZ, alpha),
      rightArmX: lerp(a.rightArmX, b.rightArmX, alpha),
      rightArmY: lerp(a.rightArmY, b.rightArmY, alpha),
      rightArmZ: lerp(a.rightArmZ, b.rightArmZ, alpha),
      leftArmX: lerp(a.leftArmX, b.leftArmX, alpha),
      leftArmY: lerp(a.leftArmY, b.leftArmY, alpha),
      leftArmZ: lerp(a.leftArmZ, b.leftArmZ, alpha),
      rightLegX: lerp(a.rightLegX, b.rightLegX, alpha),
      rightLegY: lerp(a.rightLegY, b.rightLegY, alpha),
      rightLegZ: lerp(a.rightLegZ, b.rightLegZ, alpha),
      leftLegX: lerp(a.leftLegX, b.leftLegX, alpha),
      leftLegY: lerp(a.leftLegY, b.leftLegY, alpha),
      leftLegZ: lerp(a.leftLegZ, b.leftLegZ, alpha),
    };
  }

  return {
    ...base,
    isEmotecraft: false,
    hasHeadPose: false,
    bodyY: kf.bodyY,
    bodyYaw: kf.bodyYaw,
    upperX: kf.upperX,
    upperY: kf.upperY,
    upperZ: kf.upperZ,
    headX: kf.headX,
    headY: kf.headY,
    headZ: kf.headZ,
    rightArmX: kf.rightArmX,
    rightArmY: kf.rightArmY,
    rightArmZ: kf.rightArmZ,
    leftArmX: kf.leftArmX,
    leftArmY: kf.leftArmY,
    leftArmZ: kf.leftArmZ,
    rightLegX: kf.rightLegX,
    rightLegY: kf.rightLegY,
    rightLegZ: kf.rightLegZ,
    leftLegX: kf.leftLegX,
    leftLegY: kf.leftLegY,
    leftLegZ: kf.leftLegZ,
  };
}

export function getClipTotalDurationSec(clip: AnimationClip, loop: boolean): number {
  if (clip.parts) {
    const ticks = loop ? clip.endTick : Math.max(clip.endTick + 3, clip.stopTick);
    return Math.max(0.2, (ticks - clip.beginTick) / TICKS_PER_SECOND);
  }
  return Math.max(0.2, clip.duration);
}

function buildKeyframes(count: number, fn: (t: number) => BodyKeyframe): BodyKeyframe[] {
  const out: BodyKeyframe[] = [];
  for (let i = 0; i <= count; i++) {
    const t = i / count;
    out.push({ ...fn(t), t });
  }
  return out;
}

export const BUILTIN_ANIMATIONS: AnimationClip[] = [
  {
    id: 'cozy_sit',
    name: 'Cozy Sit',
    author: 'Baseplate',
    duration: 2.2,
    isLoop: true,
    beginTick: 0,
    endTick: 44,
    returnTick: 0,
    stopTick: 48,
    easeBefore: true,
    source: 'builtin',
    keyframes: buildKeyframes(24, (t) => {
      const g = t * Math.PI * 2;
      const sinG = Math.sin(g);
      const cosG = Math.cos(g);
      const sin2 = Math.sin(g * 2);
      const cos2 = Math.cos(g * 2);
      return {
        t,
        bodyY: -9.85 * PX + Math.abs(sinG) * 0.016,
        bodyYaw: 0,
        upperX: -0.09 + cos2 * 0.03,
        upperY: sinG * 0.085,
        upperZ: sinG * 0.065,
        headX: 0.08 + sin2 * 0.09,
        headY: sinG * 0.14,
        headZ: sinG * 0.11,
        rightArmX: 0.44 + sin2 * 0.085,
        rightArmY: -0.08,
        rightArmZ: 0.18 + cosG * 0.045,
        leftArmX: 0.44 + Math.sin(g * 2 + 0.45) * 0.085,
        leftArmY: 0.08,
        leftArmZ: -0.18 + cosG * 0.045,
        rightLegX: 1.46 + sin2 * 0.045,
        rightLegY: -0.24,
        rightLegZ: 0.12,
        leftLegX: 1.46 - sin2 * 0.045,
        leftLegY: 0.24,
        leftLegZ: -0.12,
      };
    }),
  },
  {
    id: 'vibe_bounce',
    name: 'Vibe Bounce',
    author: 'Baseplate',
    duration: 1.6,
    isLoop: true,
    beginTick: 0,
    endTick: 32,
    returnTick: 0,
    stopTick: 36,
    easeBefore: true,
    source: 'builtin',
    keyframes: buildKeyframes(20, (t) => {
      const g = t * Math.PI * 2;
      const sinG = Math.sin(g);
      const bounce = Math.abs(Math.sin(g * 2));
      return {
        t,
        bodyY: -bounce * 0.065,
        bodyYaw: sinG * 0.14,
        upperX: -0.08 * bounce,
        upperY: sinG * 0.16,
        upperZ: sinG * 0.09,
        headX: 0.12 * bounce,
        headY: -sinG * 0.1,
        headZ: -sinG * 0.12,
        rightArmX: 0.85 + Math.sin(g * 2) * 0.35,
        rightArmY: 0.32,
        rightArmZ: 0.25 + sinG * 0.14,
        leftArmX: 0.85 - Math.sin(g * 2) * 0.35,
        leftArmY: -0.32,
        leftArmZ: -0.25 + sinG * 0.14,
        rightLegX: sinG * 0.24,
        rightLegY: 0,
        rightLegZ: 0.08 + bounce * 0.06,
        leftLegX: -sinG * 0.24,
        leftLegY: 0,
        leftLegZ: -0.08 - bounce * 0.06,
      };
    }),
  },
  {
    id: 'wave',
    name: 'Wave',
    author: 'Baseplate',
    duration: 1.8,
    isLoop: true,
    beginTick: 0,
    endTick: 36,
    returnTick: 0,
    stopTick: 40,
    easeBefore: true,
    source: 'builtin',
    keyframes: buildKeyframes(18, (t) => {
      const g = t * Math.PI * 2;
      const wave = Math.sin(g * 2);
      return {
        t,
        bodyY: Math.abs(Math.sin(g)) * 0.02,
        bodyYaw: 0.12,
        upperX: 0.04,
        upperY: -0.14,
        upperZ: -0.06 + wave * 0.03,
        headX: -0.06,
        headY: 0.12,
        headZ: -0.1 + wave * 0.06,
        rightArmX: 2.55,
        rightArmY: 0.15,
        rightArmZ: 0.35 + wave * 0.34,
        leftArmX: 0.08,
        leftArmY: 0,
        leftArmZ: -0.1,
        rightLegX: 0.04,
        rightLegY: 0,
        rightLegZ: 0.05,
        leftLegX: -0.04,
        leftLegY: 0,
        leftLegZ: -0.05,
      };
    }),
  },
  {
    id: 't_pose',
    name: 'T-Pose',
    author: 'Baseplate',
    duration: 1.6,
    isLoop: true,
    beginTick: 0,
    endTick: 32,
    returnTick: 0,
    stopTick: 36,
    easeBefore: true,
    source: 'builtin',
    keyframes: buildKeyframes(12, (t) => {
      const g = t * Math.PI * 2;
      return {
        t,
        bodyY: 0.06 + Math.sin(g) * 0.035,
        bodyYaw: 0,
        upperX: 0,
        upperY: 0,
        upperZ: 0,
        headX: 0,
        headY: 0,
        headZ: 0,
        rightArmX: 0,
        rightArmY: 0,
        rightArmZ: Math.PI * 0.48,
        leftArmX: 0,
        leftArmY: 0,
        leftArmZ: -Math.PI * 0.48,
        rightLegX: 0,
        rightLegY: 0,
        rightLegZ: 0.02,
        leftLegX: 0,
        leftLegY: 0,
        leftLegZ: -0.02,
      };
    }),
  },
];
