import type { CSSProperties } from 'react';

export type SketchGifName =
  | 'together'
  | 'serverList'
  | 'refresh'
  | 'host'
  | 'pass'
  | 'submit'
  | 'allServers'
  | 'public'
  | 'passworded'
  | 'backToMenu'
  | 'cancel'
  | 'num2'
  | 'num4'
  | 'num8'
  | 'num12'
  | 'optionalPass'
  | 'maxPlayers'
  | 'serverName'
  | 'joinBtn';

interface GifSpec {
  src: string;
  alt: string;
  natW: number;
  natH: number;
  inkX: number;
  inkY: number;
  inkW: number;
  inkH: number;
  pad: number;
}

const GIF_SPECS: Record<SketchGifName, GifSpec> = {
  together: {
    src: '/assets/aistudio/tremelique-vivo-640x640__10__5483cd36.gif',
    alt: 'Together',
    natW: 640,
    natH: 640,
    inkX: 9,
    inkY: 245,
    inkW: 604,
    inkH: 207,
    pad: 8,
  },
  serverList: {
    src: '/assets/aistudio/tremelique-vivo-640x640__11__0098721e.gif',
    alt: 'Server List',
    natW: 640,
    natH: 640,
    inkX: 50,
    inkY: 62,
    inkW: 507,
    inkH: 478,
    pad: 16,
  },
  refresh: {
    src: '/assets/aistudio/tremelique-vivo-960x640_05908cc0.gif',
    alt: 'Refresh',
    natW: 960,
    natH: 640,
    inkX: 50,
    inkY: 208,
    inkW: 671,
    inkH: 214,
    pad: 16,
  },
  host: {
    src: '/assets/aistudio/tremelique-vivo-960x640__1__95f1d5ae.gif',
    alt: 'Host',
    natW: 960,
    natH: 640,
    inkX: 217,
    inkY: 205,
    inkW: 484,
    inkH: 270,
    pad: 16,
  },
  pass: {
    src: '/assets/aistudio/tremelique-vivo-960x640__2__1473ef1e.gif',
    alt: 'Pass',
    natW: 960,
    natH: 640,
    inkX: 198,
    inkY: 215,
    inkW: 338,
    inkH: 286,
    pad: 16,
  },
  submit: {
    src: '/assets/aistudio/tremelique-vivo-960x640__3__14b451c3.gif',
    alt: 'Submit',
    natW: 960,
    natH: 640,
    inkX: 150,
    inkY: 347,
    inkW: 582,
    inkH: 184,
    pad: 16,
  },
  allServers: {
    src: '/assets/aistudio/tremelique-vivo-960x640__4__1a467c6e.gif',
    alt: 'All Servers',
    natW: 960,
    natH: 640,
    inkX: 81,
    inkY: 222,
    inkW: 867,
    inkH: 182,
    pad: 10,
  },
  public: {
    src: '/assets/aistudio/tremelique-vivo-960x640__5__bc600c5f.gif',
    alt: 'Public',
    natW: 960,
    natH: 640,
    inkX: 121,
    inkY: 201,
    inkW: 550,
    inkH: 221,
    pad: 16,
  },
  passworded: {
    src: '/assets/aistudio/tremelique-vivo-960x640__6__227cbcc3.gif',
    alt: 'Passworded',
    natW: 960,
    natH: 640,
    inkX: 121,
    inkY: 194,
    inkW: 715,
    inkH: 228,
    pad: 16,
  },
  backToMenu: {
    src: '/assets/aistudio/tremelique-vivo-960x640__8__cd8c5b27.gif',
    alt: 'Back to Menu',
    natW: 960,
    natH: 640,
    inkX: 48,
    inkY: 239,
    inkW: 811,
    inkH: 202,
    pad: 16,
  },
  cancel: {
    src: '/assets/aistudio/tremelique-vivo-960x640__7__9c2d45a4.gif',
    alt: 'Cancel',
    natW: 960,
    natH: 640,
    inkX: 125,
    inkY: 239,
    inkW: 590,
    inkH: 194,
    pad: 16,
  },
  num2: {
    src: '/assets/aistudio/tremelique-vivo-960x640__9__602b11ae.gif',
    alt: '2',
    natW: 960,
    natH: 640,
    inkX: 386,
    inkY: 168,
    inkW: 189,
    inkH: 220,
    pad: 16,
  },
  num4: {
    src: '/assets/aistudio/tremelique-vivo-960x640__10__007f6669.gif',
    alt: '4',
    natW: 960,
    natH: 640,
    inkX: 387,
    inkY: 177,
    inkW: 152,
    inkH: 230,
    pad: 16,
  },
  num8: {
    src: '/assets/aistudio/tremelique-vivo-960x640__11__8af588e2.gif',
    alt: '8',
    natW: 960,
    natH: 640,
    inkX: 406,
    inkY: 177,
    inkW: 141,
    inkH: 234,
    pad: 16,
  },
  num12: {
    src: '/assets/aistudio/tremelique-vivo-960x640__12__d81996a3.gif',
    alt: '12',
    natW: 960,
    natH: 640,
    inkX: 304,
    inkY: 219,
    inkW: 308,
    inkH: 235,
    pad: 16,
  },
  optionalPass: {
    src: '/assets/aistudio/tremelique-vivo-960x640__13__44239179.gif',
    alt: 'Optional Pass',
    natW: 960,
    natH: 640,
    inkX: 28,
    inkY: 163,
    inkW: 867,
    inkH: 215,
    pad: 16,
  },
  maxPlayers: {
    src: '/assets/aistudio/tremelique-vivo-960x640__14__f86ac7b5.gif',
    alt: 'Max Players',
    natW: 960,
    natH: 640,
    inkX: 31,
    inkY: 222,
    inkW: 839,
    inkH: 213,
    pad: 16,
  },
  serverName: {
    src: '/assets/aistudio/tremelique-vivo-960x640__15__3ccef79b.gif',
    alt: 'Server Name',
    natW: 960,
    natH: 640,
    inkX: 43,
    inkY: 228,
    inkW: 840,
    inkH: 197,
    pad: 16,
  },
  joinBtn: {
    src: '/assets/aistudio/tremelique-vivo-960x640__17__c1ea36e8.gif',
    alt: 'Join',
    natW: 960,
    natH: 640,
    inkX: 195,
    inkY: 259,
    inkW: 373,
    inkH: 217,
    pad: 20,
  },
};

interface SketchGifProps {
  name: SketchGifName;
  className?: string;
  imgClassName?: string;
  style?: CSSProperties;
}

/**
 * Renders a hand-drawn animated GIF cropped mathematically to its exact ink bounding box
 * so every label stays centered, proportional, and never clips on any side.
 */
export function SketchGif({ name, className = '', imgClassName = '', style }: SketchGifProps) {
  const spec = GIF_SPECS[name];
  const cropX = Math.max(0, spec.inkX - spec.pad);
  const cropY = Math.max(0, spec.inkY - spec.pad);
  const cropW = Math.min(spec.natW - cropX, spec.inkW + spec.pad * 2);
  const cropH = Math.min(spec.natH - cropY, spec.inkH + spec.pad * 2);

  return (
    <span
      className={`relative inline-block overflow-hidden shrink-0 select-none ${className}`}
      style={{
        aspectRatio: `${cropW} / ${cropH}`,
        ...style,
      }}
    >
      <img
        src={spec.src}
        alt={spec.alt}
        draggable={false}
        className={`absolute max-w-none pointer-events-none select-none ${imgClassName}`}
        style={{
          width: `${(spec.natW / cropW) * 100}%`,
          height: `${(spec.natH / cropH) * 100}%`,
          left: `${-(cropX / cropW) * 100}%`,
          top: `${-(cropY / cropH) * 100}%`,
        }}
      />
    </span>
  );
}
