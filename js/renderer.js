// DELIVERY ROBOT v1.2 — Fullscreen PBR Cook-Torrance GGX + 2048px PCF Shadow WebGL Renderer
window.MedBot = window.MedBot || {};

(function (MB) {
  'use strict';

  const M = MB.Math;

  function tempToFlirRGB(tempC) {
    if (tempC < 15) {
      const t = M.clamp((tempC - 2) / 13, 0, 1);
      return [0.05 + t * 0.10, 0.78 - t * 0.45, 0.96 - t * 0.10, 1];
    }
    const stops = [
      { t: 22, c: [0.12, 0.14, 0.48] }, { t: 35, c: [0.46, 0.10, 0.65] },
      { t: 50, c: [0.85, 0.14, 0.25] }, { t: 65, c: [0.98, 0.48, 0.08] },
      { t: 82, c: [0.99, 0.88, 0.18] }, { t: 98, c: [1.00, 1.00, 0.92] }
    ];
    if (tempC <= stops[0].t) return [stops[0].c[0], stops[0].c[1], stops[0].c[2], 1];
    for (let i = 0; i < stops.length - 1; i++) {
      if (tempC <= stops[i+1].t) {
        const f = (tempC - stops[i].t) / (stops[i+1].t - stops[i].t);
        const a = stops[i].c, b = stops[i+1].c;
        return [a[0]+(b[0]-a[0])*f, a[1]+(b[1]-a[1])*f, a[2]+(b[2]-a[2])*f, 1];
      }
    }
    return [1, 1, 0.95, 1];
  }

  function createRenderer(canvas) {
    const gl = canvas.getContext('webgl', { antialias: true, alpha: false, powerPreference: 'high-performance' });
    if (!gl) throw new Error('WebGL недоступен в этом браузере');

    const shVs = `attribute vec3 aPos; uniform mat4 uLightVP, uModel; void main() { gl_Position = uLightVP * uModel * vec4(aPos, 1.0); }`;
    const shFs = `precision highp float; vec4 packD(float v){ vec4 e=fract(vec4(1.0,255.0,65025.0,16581375.0)*v); return e-e.yzww*vec4(1.0/255.0,1.0/255.0,1.0/255.0,0.0); } void main(){ gl_FragColor=packD(gl_FragCoord.z); }`;

    const pbrVs = `
      attribute vec3 aPos, aNorm; attribute vec2 aUv;
      uniform mat4 uProj, uView, uModel, uLightVP; uniform mat3 uNormMat;
      varying vec3 vNorm, vWorldPos; varying vec2 vUv; varying vec4 vShadowPos;
      void main() {
        vec4 wp = uModel * vec4(aPos, 1.0); vWorldPos = wp.xyz;
        vNorm = normalize(uNormMat * aNorm); vUv = aUv; vShadowPos = uLightVP * wp;
        gl_Position = uProj * uView * wp;
      }`;

    const pbrFs = `
      precision highp float;
      varying vec3 vNorm, vWorldPos; varying vec2 vUv; varying vec4 vShadowPos;
      uniform vec3 uCamPos, uLightDir, uFogColor, uHeadPos, uHeadDir; uniform vec4 uColor;
      uniform float uMetal, uRough, uEmissive, uUseTex, uThermal, uHighlight, uFogDensity, uAmbMul, uHeadOn;
      uniform sampler2D uTex, uShadowMap;
      const float PI = 3.14159265;
      float unpackD(vec4 r){ return dot(r, vec4(1.0,1.0/255.0,1.0/65025.0,1.0/16581375.0)); }
      float calcShadow(vec4 sp, vec3 N, vec3 L) {
        vec3 sc = sp.xyz / sp.w * 0.5 + 0.5;
        if (sc.x < 0.01 || sc.x > 0.99 || sc.y < 0.01 || sc.y > 0.99 || sc.z > 0.995) return 1.0;
        float bias = max(0.0014 * (1.0 - dot(N, L)), 0.0005), tx = 1.0 / 2048.0, lit = 0.0;
        for (int x = -1; x <= 1; x++) for (int y = -1; y <= 1; y++)
          lit += (sc.z - bias <= unpackD(texture2D(uShadowMap, sc.xy + vec2(float(x), float(y)) * tx * 1.45))) ? 1.0 : 0.25;
        return lit / 9.0;
      }
      void main() {
        vec3 base = uColor.rgb;
        if (uUseTex > 0.5) {
          vec4 tCol = texture2D(uTex, vUv);
          if (tCol.a < 0.35) discard;
          base *= tCol.rgb;
        }
        vec3 N = normalize(vNorm), V = normalize(uCamPos - vWorldPos);
        if (uThermal > 0.5) {
          float rim = 0.65 + 0.35 * max(dot(N, V), 0.0);
          gl_FragColor = vec4(base * rim + base * uEmissive * 0.55, 1.0);
          return;
        }
        vec3 L = normalize(uLightDir), H = normalize(V + L);
        float NoL = max(dot(N, L), 0.0), NoV = max(dot(N, V), 0.001), NoH = max(dot(N, H), 0.0), VoH = max(dot(V, H), 0.0);
        float rough = clamp(uRough, 0.05, 0.98);
        // Subtle procedural micro-grain roughness for vulcanized rubber & matte powder-coated metal!
        float grain = sin(vWorldPos.x * 230.0) * cos(vWorldPos.y * 230.0) * sin(vWorldPos.z * 230.0);
        if (rough > 0.55) {
          rough = clamp(rough + grain * 0.045, 0.05, 0.98);
          base *= (1.0 + grain * 0.025);
        }
        float a = rough * rough, a2 = a * a;
        float dDen = (NoH * NoH * (a2 - 1.0) + 1.0);
        float D = a2 / (PI * dDen * dDen + 0.0001);
        float k = ((rough + 1.0) * (rough + 1.0)) / 8.0;
        float G = (NoV / (NoV * (1.0 - k) + k)) * (NoL / (NoL * (1.0 - k) + k));
        vec3 F0 = mix(vec3(0.04), base, uMetal);
        vec3 F = F0 + (1.0 - F0) * pow(1.0 - VoH, 5.0);
        vec3 spec = (D * G * F) / (4.0 * NoV * NoL + 0.001);
        vec3 kD = (1.0 - F) * (1.0 - uMetal);
        float sh = calcShadow(vShadowPos, N, L);
        vec3 direct = (kD * base / PI + spec) * vec3(2.42, 2.34, 2.22) * NoL * sh;
        // Studio 3-point fill & cool rim light for realistic anodized sheet metal, aluminum 2020 & foil depth!
        vec3 L2 = normalize(vec3(-0.68, -0.55, 0.52));
        float NoL2 = max(dot(N, L2), 0.0);
        vec3 H2 = normalize(V + L2);
        float spec2 = pow(max(dot(N, H2), 0.0), mix(14.0, 110.0, 1.0 - rough)) * (0.22 + 0.62 * uMetal);
        vec3 fillLight = (kD * base * 0.42 + F * spec2) * vec3(0.76, 0.86, 1.0) * NoL2;
        // 3-Zone Studio Workshop IBL (Floor bounce + Crisp Metallic Horizon Band + Dual Overhead Softboxes!)
        vec3 R = reflect(-V, N);
        float horizonBand = smoothstep(-0.14, 0.14, R.z);
        vec3 envRefl = mix(vec3(0.18, 0.21, 0.26), vec3(0.86, 0.90, 0.96), horizonBand);
        envRefl += vec3(1.0, 0.97, 0.92) * pow(max(dot(R, normalize(vec3(-0.55, 0.48, 0.72))), 0.0), 22.0) * (1.0 - rough) * 0.78;
        envRefl += vec3(0.82, 0.92, 1.0) * pow(max(dot(R, normalize(vec3( 0.62,-0.35, 0.70))), 0.0), 28.0) * (1.0 - rough) * 0.52;
        // Subtle floor contact AO so tires and lower metal hull feel grounded!
        float ao = mix(0.76, 1.0, smoothstep(0.0, 0.12, vWorldPos.z));
        vec3 hemi = mix(vec3(0.20, 0.22, 0.27), vec3(0.56, 0.60, 0.66), N.z * 0.5 + 0.5) * ao;
        // Real 6000K LED Headlamp Spotlight Cone from Mast C270 (active at Night & in Heavy Fog!)
        vec3 headLit = vec3(0.0);
        if (uHeadOn > 0.05) {
          vec3 toF = vWorldPos - uHeadPos;
          float dH = length(toF);
          vec3 dirH = toF / max(dH, 0.001);
          float cone = smoothstep(0.66, 0.93, dot(dirH, normalize(uHeadDir)));
          float atten = cone / (1.0 + 0.32 * dH + 0.20 * dH * dH);
          float NoHLight = max(dot(N, -dirH), 0.14);
          headLit = (kD * base / PI + vec3(0.14) * spec) * vec3(5.2, 5.0, 4.4) * NoHLight * atten * uHeadOn;
        }
        // Subtle CAD workshop inspection fill light from camera when looking underneath chassis or deep inside power bay!
        float camDist = length(uCamPos - vWorldPos);
        float camFillAmt = smoothstep(0.16, -0.04, uCamPos.z) * 0.44 + smoothstep(0.82, 0.22, camDist) * 0.30;
        vec3 camFill = (kD * base * 0.62 + F * pow(NoV, 5.0) * 0.16) * vec3(0.92, 0.96, 1.0) * max(dot(N, V), 0.0) * camFillAmt;
        vec3 col = (direct + fillLight + camFill + kD * base * hemi * 0.90 + envRefl * F * (1.0 - rough * 0.66) * (0.52 + 0.48 * sh)) * uAmbMul + headLit + base * uEmissive;
        if (uHighlight > 0.5) {
          float rim = pow(1.0 - max(dot(N, V), 0.0), 2.2);
          col = mix(col, vec3(0.08, 0.86, 1.0), 0.25 + rim * 0.65);
        }
        col = col / (col + vec3(0.90));
        col = pow(col, vec3(1.0 / 2.15));
        if (uFogDensity > 0.001) {
          float distCam = length(uCamPos - vWorldPos);
          float fogF = 1.0 - exp(-pow(distCam * uFogDensity, 1.55));
          col = mix(col, uFogColor, clamp(fogF, 0.0, 0.94));
        }
        gl_FragColor = vec4(col, 1.0);
      }`;

    function compile(t, s) {
      const sh = gl.createShader(t);
      gl.shaderSource(sh, s);
      gl.compileShader(sh);
      if (!gl.getShaderParameter(sh, gl.COMPILE_STATUS)) throw new Error(gl.getShaderInfoLog(sh));
      return sh;
    }
    function link(vs, fs) {
      const p = gl.createProgram();
      gl.attachShader(p, compile(gl.VERTEX_SHADER, vs));
      gl.attachShader(p, compile(gl.FRAGMENT_SHADER, fs));
      gl.linkProgram(p);
      return p;
    }

    const progShadow = link(shVs, shFs);
    const progPBR = link(pbrVs, pbrFs);
    const locS = {
      aPos: gl.getAttribLocation(progShadow, 'aPos'),
      uLightVP: gl.getUniformLocation(progShadow, 'uLightVP'),
      uModel: gl.getUniformLocation(progShadow, 'uModel')
    };
    const locP = {
      aPos: gl.getAttribLocation(progPBR, 'aPos'),
      aNorm: gl.getAttribLocation(progPBR, 'aNorm'),
      aUv: gl.getAttribLocation(progPBR, 'aUv'),
      uProj: gl.getUniformLocation(progPBR, 'uProj'),
      uView: gl.getUniformLocation(progPBR, 'uView'),
      uModel: gl.getUniformLocation(progPBR, 'uModel'),
      uNormMat: gl.getUniformLocation(progPBR, 'uNormMat'),
      uLightVP: gl.getUniformLocation(progPBR, 'uLightVP'),
      uCamPos: gl.getUniformLocation(progPBR, 'uCamPos'),
      uLightDir: gl.getUniformLocation(progPBR, 'uLightDir'),
      uColor: gl.getUniformLocation(progPBR, 'uColor'),
      uMetal: gl.getUniformLocation(progPBR, 'uMetal'),
      uRough: gl.getUniformLocation(progPBR, 'uRough'),
      uEmissive: gl.getUniformLocation(progPBR, 'uEmissive'),
      uUseTex: gl.getUniformLocation(progPBR, 'uUseTex'),
      uThermal: gl.getUniformLocation(progPBR, 'uThermal'),
      uHighlight: gl.getUniformLocation(progPBR, 'uHighlight'),
      uFogColor: gl.getUniformLocation(progPBR, 'uFogColor'),
      uFogDensity: gl.getUniformLocation(progPBR, 'uFogDensity'),
      uAmbMul: gl.getUniformLocation(progPBR, 'uAmbMul'),
      uHeadPos: gl.getUniformLocation(progPBR, 'uHeadPos'),
      uHeadDir: gl.getUniformLocation(progPBR, 'uHeadDir'),
      uHeadOn: gl.getUniformLocation(progPBR, 'uHeadOn'),
      uTex: gl.getUniformLocation(progPBR, 'uTex'),
      uShadowMap: gl.getUniformLocation(progPBR, 'uShadowMap')
    };

    // 2048x2048 PCF Shadow Map FBO
    const SH_SIZE = 2048;
    const shadowTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, shadowTex);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, SH_SIZE, SH_SIZE, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.NEAREST);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    const shadowFBO = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFBO);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, shadowTex, 0);
    const shadowRB = gl.createRenderbuffer();
    gl.bindRenderbuffer(gl.RENDERBUFFER, shadowRB);
    gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT16, SH_SIZE, SH_SIZE);
    gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, shadowRB);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);

    const assets = MB.Assets.initAssets(gl);
    const meshes = assets.meshes;
    const tex = assets.textures;

    const viewState = {
      camMode: 'chase',    // 'chase' | 'orbit' | 'fpv' | 'wheel' | 'bay' | 'box'
      yaw: 0.0,
      pitch: 0.38,
      dist: 1.78,
      targetYaw: 0.0,
      targetPitch: 0.38,
      targetDist: 1.78,
      panX: 0.0,
      panY: 0.0,
      panZ: 0.0,
      targetPanX: 0.0,
      targetPanY: 0.0,
      targetPanZ: 0.0,
      underGround: false,
      smoothChaseYaw: 0,
      showLidar: true,
      showCom: false,
      showForces: true,
      showAirflow: false,
      thermalView: false,
      cutawayView: false,
      explode: 0.0,        // Smooth animated Exploded CAD View factor (0..1)
      explodeTarget: 0.0,
      lightTheme: false,
      selectedPartId: null
    };

    let drawQueue = [];
    let pickables = [];
    let lastProjM = null;
    let lastViewM = null;
    let lastCam = null;

    function queuePart(mesh, modelMat, color, metal, rough, tempC, emissive, texture, castShadow, partId) {
      drawQueue.push({
        mesh,
        modelMat,
        color,
        metal: metal === undefined ? 0.1 : metal,
        rough: rough === undefined ? 0.5 : rough,
        tempC: tempC === undefined ? null : tempC,
        emissive: emissive || 0.0,
        tex: texture || null,
        castShadow: castShadow === undefined ? true : castShadow,
        partId: partId || null
      });
    }

    function addPickable(id, c, r, priority) {
      pickables.push({ id, c, r, priority: priority || 0 });
    }

    function queueStrut2020(pA, pB, thick, withWire, partId) {
      const T_AMB = MB.Physics.CONST.T_AMB;
      let dx = pB[0]-pA[0], dy = pB[1]-pA[1], dz = pB[2]-pA[2];
      const len = Math.hypot(dx, dy, dz) || 0.001;
      dx /= len; dy /= len; dz /= len;
      const mx = pA[0] + dx*len*0.5, my = pA[1] + dy*len*0.5, mz = pA[2] + dz*len*0.5;
      let rx = 0, ry = 1, rz = 0;
      if (Math.abs(dy) > 0.92) { rx = 1; ry = 0; rz = 0; }
      let ux = dy*rz - dz*ry, uy = dz*rx - dx*rz, uz = dx*ry - dy*rx;
      const ul = Math.hypot(ux, uy, uz) || 1;
      ux /= ul; uy /= ul; uz /= ul;
      const vx = uy*dz - uz*dy, vy = uz*dx - ux*dz, vz = ux*dy - uy*dx;
      const m = new Float32Array([
        dx*len, dy*len, dz*len, 0,
        vx*thick, vy*thick, vz*thick, 0,
        ux*thick, uy*thick, uz*thick, 0,
        mx, my, mz, 1
      ]);
      queuePart(meshes.extr2020, m, [0.88,0.91,0.95,1], 0.92, 0.20, T_AMB+2, 0, null, true, partId);
      // Black ABS 2020 end-caps + cast aluminum L-corner gussets with stainless M5 bolts at strut joints!
      for (const frac of [0.06, 0.94]) {
        const cx = pA[0] + dx*len*frac, cy = pA[1] + dy*len*frac, cz = pA[2] + dz*len*frac;
        const mGus = new Float32Array([
          dx*0.020, dy*0.020, dz*0.020, 0,
          vx*(thick*1.12), vy*(thick*1.12), vz*(thick*1.12), 0,
          ux*(thick*1.18), uy*(thick*1.18), uz*(thick*1.18), 0,
          cx - ux*(thick*0.08), cy - uy*(thick*0.08), cz - uz*(thick*0.08), 1
        ]);
        queuePart(meshes.bevBox, mGus, [0.76,0.80,0.86,1], 0.90, 0.24, T_AMB+2, 0, null, false, partId);
      }
      // Black plastic 20x20x3 mm end-cap at outer wheel end
      const mCap = new Float32Array([
        dx*0.003, dy*0.003, dz*0.003, 0,
        vx*thick, vy*thick, vz*thick, 0,
        ux*thick, uy*thick, uz*thick, 0,
        pB[0], pB[1], pB[2], 1
      ]);
      queuePart(meshes.flatBox, mCap, [0.08,0.09,0.11,1], 0.08, 0.55, T_AMB+2, 0, null, false, partId);
      if (withWire) {
        const wOff = thick * 0.62;
        const mw = new Float32Array([
          dx*len, dy*len, dz*len, 0,
          vx*0.005, vy*0.005, vz*0.005, 0,
          ux*0.005, uy*0.005, uz*0.005, 0,
          mx + ux*wOff, my + uy*wOff, mz + uz*wOff, 1
        ]);
        queuePart(meshes.flatBox, mw, [0.06,0.07,0.08,1], 0.08, 0.55, T_AMB+4, 0, null, false, partId);
        // 3x Black Nylon Cable Zip-Ties clamping the motor cable tightly to the 2020 aluminum extrusion!
        for (const zf of [0.25, 0.50, 0.75]) {
          const zx = pA[0] + dx*len*zf, zy = pA[1] + dy*len*zf, zz = pA[2] + dz*len*zf;
          const mz = new Float32Array([
            dx*0.0045, dy*0.0045, dz*0.0045, 0,
            vx*(thick*1.16), vy*(thick*1.16), vz*(thick*1.16), 0,
            ux*(thick*1.32), uy*(thick*1.32), uz*(thick*1.32), 0,
            zx + ux*(thick*0.14), zy + uy*(thick*0.14), zz + uz*(thick*0.14), 1
          ]);
          queuePart(meshes.flatBox, mz, [0.05,0.06,0.07,1], 0.08, 0.52, T_AMB+2, 0, null, false, partId);
        }
      }
    }

    function queueWheel(w, idx, sim) {
      const T_AMB = MB.Physics.CONST.T_AMB;
      let baseW = M.m4Mul(M.m4Trans(w.x, w.y, w.z), M.m4RotZ(sim.yaw));
      baseW = M.m4Mul(baseW, M.m4RotX(-sim.roll));
      baseW = M.m4Mul(baseW, M.m4RotX(-Math.PI / 2));
      baseW = M.m4Mul(baseW, M.m4RotZ(w.rot));
      const tireT = sim.temp.tires[idx];
      const tireCol = w.slipping ? [0.46,0.16,0.13,1] : [0.92,0.92,0.94,1];
      const lugCol = w.slipping ? [0.34,0.11,0.09,1] : [0.055,0.06,0.07,1];

      // Bulbous sculpted off-road rubber tire carcass with grained sidewall & white technical lettering!
      queuePart(meshes.tire, M.m4Mul(baseW, M.m4Scale(0.150, 0.150, 0.068)), tireCol, 0.02, 0.88, tireT, 0, tex.tireSide, true, 'wheel');

      // 3-Row Chunky Off-Road Tread Blocks (Heavy shoulder lugs + staggered center chevrons!)
      for (let i = 0; i < 16; i++) {
        const a = (i / 16) * Math.PI * 2;
        const aHalf = a + Math.PI / 16;
        const lugL = M.m4Mul(M.m4Mul(baseW, M.m4RotZ(a)), M.m4Mul(M.m4Trans(0.0755, 0,  0.021), M.m4Mul(M.m4RotX( 0.24), M.m4Scale(0.013, 0.021, 0.024))));
        const lugR = M.m4Mul(M.m4Mul(baseW, M.m4RotZ(aHalf)), M.m4Mul(M.m4Trans(0.0755, 0, -0.021), M.m4Mul(M.m4RotX(-0.24), M.m4Scale(0.013, 0.021, 0.024))));
        const lugC = M.m4Mul(M.m4Mul(baseW, M.m4RotZ(a + (i%2 ? 0.08 : -0.08))), M.m4Mul(M.m4Trans(0.077, 0, 0), M.m4Mul(M.m4RotX(i%2 ? 0.35 : -0.35), M.m4Scale(0.011, 0.016, 0.022))));
        queuePart(meshes.bevBox, lugL, lugCol, 0.02, 0.90, tireT, 0, null, true, 'wheel');
        queuePart(meshes.bevBox, lugR, lugCol, 0.02, 0.90, tireT, 0, null, true, 'wheel');
        queuePart(meshes.bevBox, lugC, lugCol, 0.02, 0.88, tireT, 0, null, false, 'wheel');
      }

      // Deep-Dish Gloss-Black 5-Spoke Aluminum Beadlock Rim + 6x Stainless Beadlock Bolts + Valve Stem!
      queuePart(meshes.rim, M.m4Mul(baseW, M.m4Scale(0.090, 0.090, 0.056)), [0.07,0.08,0.10,1], 0.68, 0.20, T_AMB+3, 0, null, true, 'wheel');
      for (let s = 0; s < 5; s++) {
        const ang = (s / 5) * Math.PI * 2;
        queuePart(meshes.bevBox, M.m4Mul(M.m4Mul(baseW, M.m4RotZ(ang)), M.m4Mul(M.m4Trans(0.022, 0, 0), M.m4Scale(0.042, 0.011, 0.026))), [0.10,0.11,0.13,1], 0.72, 0.22, T_AMB+3, 0, null, true, 'wheel');
      }
      // 6x Stainless M3 beadlock perimeter bolts on outer rim face + brass tire valve stem
      const outSign = idx < 3 ? 1 : -1;
      for (let b = 0; b < 6; b++) {
        const ba = (b / 6) * Math.PI * 2;
        queuePart(meshes.hexNut, M.m4Mul(M.m4Mul(baseW, M.m4RotZ(ba)), M.m4Mul(M.m4Trans(0.039, 0, outSign * 0.027), M.m4Scale(0.0055, 0.0055, 0.004))), [0.86,0.90,0.94,1], 0.95, 0.14, T_AMB+3, 0, null, false, 'wheel');
      }
      queuePart(meshes.cyl, M.m4Mul(baseW, M.m4Mul(M.m4Trans(0.033, 0.008, outSign * 0.024), M.m4Scale(0.0038, 0.0038, 0.010))), [0.88,0.72,0.26,1], 0.94, 0.18, T_AMB+3, 0, null, false, 'wheel');
      // Recessed machined aluminum center hub cap + stainless M4 locknut
      queuePart(meshes.cyl, M.m4Mul(baseW, M.m4Scale(0.026, 0.026, 0.032)), [0.18,0.20,0.24,1], 0.85, 0.22, sim.temp.motors[idx]*0.7, 0, null, true, 'wheel');
      queuePart(meshes.hexNut, M.m4Mul(baseW, M.m4Scale(0.014, 0.014, 0.042)), [0.86,0.90,0.94,1], 0.95, 0.14, sim.temp.motors[idx]*0.7, 0, null, true, 'wheel');
      addPickable('wheel', [w.x, w.y, w.z], 0.095);

      // Rubber motor axle dust boot on inner side of hub (tilts cleanly with chassis roll!)
      const fenderM = M.m4Mul(M.m4Mul(M.m4Trans(w.x, w.y, w.z), M.m4RotZ(sim.yaw)), M.m4RotX(-sim.roll));
      const inSign = idx < 3 ? -1 : 1;
      queuePart(meshes.cyl, M.boxAt(fenderM, 0, inSign * 0.042, 0, 0.028, 0.028, 0.014, Math.PI/2, 0, 0), [0.06,0.07,0.08,1], 0.05, 0.84, sim.temp.motorCase[idx], 0, null, false, 'wheel');

      // Live 3D Water / Mud Spray Droplets kicked up behind tire when wading through stream or mud!
      if (w.onWet && Math.abs(w.omega) > 1.2 && !viewState.thermalView) {
        const dirSgn = w.omega >= 0 ? -1 : 1;
        const isMud = MB.Physics.sim.env && MB.Physics.sim.env.onMud && !(MB.Physics.sim.env.waterDepthMm > 4);
        const dropCol = isMud ? [0.36, 0.28, 0.18, 1] : [0.76, 0.92, 1.0, 1];
        const sp = Math.min(1.0, Math.abs(w.omega) / 8.0);
        for (let di = 0; di < 5; di++) {
          const ph = ((sim.simTime * (4.2 + sp * 3.5) + idx * 0.37 + di * 0.20) % 1.0);
          const dx = dirSgn * (0.065 + ph * 0.14 * sp);
          const dy = Math.sin(di * 4.1 + idx) * 0.028;
          const dz = -0.02 + ph * (0.095 * sp) - ph * ph * 0.095;
          queuePart(meshes.flatBox, M.boxAt(fenderM, dx, dy, dz, 0.012, 0.012, 0.012, ph * 3, di, ph * 2), dropCol, 0.12, 0.25, null, isMud ? 0.0 : 0.28, null, false);
        }
      }
    }

    function buildDrawQueue(underGround) {
      const P = MB.Physics;
      const sim = P.sim;
      const cfg = P.cfg;
      const C = P.CONST;
      const T_AMB = C.T_AMB;
      const thermal = viewState.thermalView;
      const cut = viewState.cutawayView;
      const I = M.m4Id();
      const C_BLK=[0.09,0.10,0.12,1], C_GLD=[0.84,0.64,0.26,1], C_GLD2=[0.74,0.54,0.20,1],
            C_ALU=[0.84,0.87,0.91,1], C_GRY=[0.46,0.50,0.56,1], C_BLU=[0.12,0.38,0.88,1],
            C_RED=[0.85,0.14,0.14,1], C_WHT=[0.96,0.97,0.99,1], C_BRS=[0.88,0.70,0.26,1], C_STL=[0.80,0.84,0.88,1];

      drawQueue = [];
      pickables = [];

      // 1. World Environment: Natural Mountain Proving Ground ('field') vs Indoor Clinic / Lab Maps!
      // Auto-hide opaque floor/terrain surfaces when camera orbits underneath the chassis (SolidWorks / Fusion 360 underside view!)
      const wth = P.getWeather ? P.getWeather() : { id: 'sun', tAmb: T_AMB, wind: 0.25, fogDens: 0 };
      const isSnow = cfg.weather === 'snow';
      const isRain = cfg.weather === 'rain';
      const bp = P.getBaseAndPostPos();

      if (cfg.obsType === 'field') {
        const zWater = P.getStreamWaterZ();
        if (!underGround) {
          // Continuous 3D Alpine Heightmap Terrain (1:1 exact geometry with physics heightmap!)
          const terTex = thermal ? null : (isSnow ? tex.terrainSnow : tex.terrainGrass);
          const terCol = thermal ? [0.09,0.12,0.28,1] : (isSnow ? [0.96,0.98,1.0,1] : (isRain ? [0.76,0.80,0.74,1] : [0.96,0.97,0.92,1]));
          const terRough = isRain ? 0.42 : (isSnow ? 0.72 : 0.88);
          queuePart(meshes.fieldTerrain, I, terCol, isRain ? 0.14 : 0.03, terRough, thermal ? wth.tAmb : null, 0, terTex, false);

          // Winding Mountain Stream Water Surface (+9°C cold alpine creek, rises +14mm in Rain!)
          const waterCol = thermal ? [0.05,0.48,0.86,1] : (isSnow ? [0.58,0.78,0.90,1] : [0.85,0.96,1.0,1]);
          queuePart(meshes.streamWater, M.m4Trans(0, 0, zWater), waterCol, 0.28, 0.08, thermal ? 9.0 : null, isSnow ? 0.04 : 0.08, thermal ? null : tex.streamWater, false);

          // Animated Whitewater Current Ripples & Foam Crests Drifting Downstream along streamCenterX(y)!
          if (!thermal) {
            for (let ri = 0; ri < 18; ri++) {
              const ry = (((sim.simTime * 0.58 + ri * 0.39) % 6.4) + 6.4) % 6.4 - 3.2;
              const rx = P.streamCenterX(ry) + Math.sin(ri * 2.7) * 0.24;
              const rLen = 0.16 + (ri % 3) * 0.09;
              queuePart(meshes.flatBox, M.boxAt(I, rx, ry, zWater + 0.004, 0.022, rLen, 0.002, 0, 0, Math.sin(ry * 0.9) * 0.22), [0.86,0.96,1.0,1], 0.1, 0.2, null, 0.22, null, false);
            }
            // Base Camp Helipad & Mountain Post 1 Field Pad
            queuePart(meshes.flatBox, M.boxAt(I, bp.base.x, bp.base.y, bp.base.z + 0.006, 0.66, 0.66, 0.008), [1,1,1,1], 0.06, 0.68, null, 0, tex.zoneBase, false);
            queuePart(meshes.flatBox, M.boxAt(I, bp.post.x, bp.post.y, bp.post.z + 0.006, 0.62, 0.62, 0.008), [1,1,1,1], 0.06, 0.68, null, 0, tex.zonePost1, false);
          }
        }
        if (!thermal) {
          // Field Medical Post Shelter Tent & Green Beacon beside Mountain Post 1!
          const tx = 2.85, ty = 0.92, tz = P.fieldHeightAt(tx, ty);
          queuePart(meshes.bevBox, M.boxAt(I, tx, ty, tz + 0.36, 0.78, 0.64, 0.72), isSnow ? [0.88,0.92,0.96,1] : [0.92,0.94,0.90,1], 0.04, 0.78, null, 0, null, true);
          queuePart(meshes.bevBox, M.boxAt(I, tx, ty, tz + 0.76, 0.86, 0.72, 0.12), [0.16,0.48,0.34,1], 0.06, 0.72, null, 0, null, true);
          // Red Medical Cross on Front Face of Field Tent
          queuePart(meshes.flatBox, M.boxAt(I, tx - 0.395, ty, tz + 0.44, 0.010, 0.18, 0.055), [0.92,0.16,0.16,1], 0.05, 0.45, null, 0.12, null, false);
          queuePart(meshes.flatBox, M.boxAt(I, tx - 0.395, ty, tz + 0.44, 0.010, 0.055, 0.18), [0.92,0.16,0.16,1], 0.05, 0.45, null, 0.12, null, false);
          // Green Field Beacon Pole
          const bx = 2.48, by = 0.85, bz = P.fieldHeightAt(bx, by);
          queuePart(meshes.cyl, M.boxAt(I, bx, by, bz + 0.45, 0.06, 0.06, 0.90), [0.22,0.34,0.30,1], 0.45, 0.40, null, 0, null, true);
          queuePart(meshes.cyl, M.boxAt(I, bx, by, bz + 0.92, 0.10, 0.10, 0.07), [0.16,0.98,0.48,1], 0.1, 0.2, null, 0.92, null, false);
        }

        // Sculpted Alpine Granite Boulders (climbable 6×6 off-road rocks matching physics FIELD_ROCKS!)
        const rocks = P.FIELD_ROCKS || [];
        for (let ri = 0; ri < rocks.length; ri++) {
          const r = rocks[ri];
          const rBaseZ = P.fieldHeightAt(r.x, r.y);
          const rCol = thermal ? [0.14,0.18,0.36,1] : (isSnow ? [0.84,0.88,0.94,1] : [0.84,0.86,0.88,1]);
          queuePart(meshes.rock, M.boxAt(I, r.x, r.y, rBaseZ + r.h * 0.36, r.rx * 2.1, r.ry * 2.1, r.h * 1.45, 0, 0, ri * 1.15), rCol, 0.06, isRain ? 0.38 : 0.84, thermal ? wth.tAmb - 1 : null, 0, thermal ? null : tex.graniteRock, true);
        }

        // 12 Layered Alpine Conifer Pine Trees (trunk + 3 stacked dark-spruce or snow-frosted cones!)
        const trees = P.FIELD_TREES || [];
        for (let ti = 0; ti < trees.length; ti++) {
          const tr = trees[ti];
          const tz = P.fieldHeightAt(tr.x, tr.y);
          const s = tr.s || tr.scale || 1.0;
          const trunkCol = thermal ? [0.14,0.16,0.30,1] : [0.34,0.23,0.15,1];
          const pineCol = thermal ? [0.10,0.16,0.32,1] : (isSnow ? [0.76,0.84,0.88,1] : [0.72,0.84,0.74,1]);
          queuePart(meshes.cyl, M.boxAt(I, tr.x, tr.y, tz + 0.24 * s, 0.13 * s, 0.13 * s, 0.52 * s), trunkCol, 0.04, 0.88, thermal ? wth.tAmb : null, 0, null, true);
          queuePart(meshes.cone, M.boxAt(I, tr.x, tr.y, tz + 0.68 * s, 0.82 * s, 0.82 * s, 0.72 * s), pineCol, 0.03, 0.85, thermal ? wth.tAmb : null, 0, thermal ? null : tex.pineNeedles, true);
          queuePart(meshes.cone, M.boxAt(I, tr.x, tr.y, tz + 1.08 * s, 0.64 * s, 0.64 * s, 0.62 * s), pineCol, 0.03, 0.85, thermal ? wth.tAmb : null, 0, thermal ? null : tex.pineNeedles, true);
          queuePart(meshes.cone, M.boxAt(I, tr.x, tr.y, tz + 1.44 * s, 0.42 * s, 0.42 * s, 0.48 * s), isSnow && !thermal ? [0.92,0.95,0.99,1] : pineCol, 0.03, 0.82, thermal ? wth.tAmb : null, 0, thermal ? null : tex.pineNeedles, true);
        }

        // Swaying & Bendable 3D Tall-Grass Zones (30-35 cm meadow stalks that physically bend flat under the 6×6 wheels!)
        if (!thermal && !underGround && P.GRASS_ZONES) {
          const grassCol = isSnow ? [0.66,0.74,0.68,1] : (isRain ? [0.22,0.44,0.18,1] : [0.34,0.58,0.22,1]);
          const grassColAlt = isSnow ? [0.78,0.84,0.80,1] : (isRain ? [0.28,0.50,0.20,1] : [0.46,0.66,0.26,1]);
          const windFreq = 2.2 + (wth.wind || 0.25) * 3.2;
          const windAmp = 0.07 + (wth.wind || 0.25) * 0.16;
          for (let zi = 0; zi < P.GRASS_ZONES.length; zi++) {
            const gz = P.GRASS_ZONES[zi];
            const stepX = 0.28, stepY = 0.28;
            let idxG = 0;
            for (let gx0 = gz.x0 + 0.12; gx0 <= gz.x1 - 0.10; gx0 += stepX) {
              for (let gy0 = gz.y0 + 0.12; gy0 <= gz.y1 - 0.10; gy0 += stepY) {
                idxG++;
                const jx = Math.sin(idxG * 12.989 + zi * 7.1) * 0.07;
                const jy = Math.cos(idxG * 78.233 + zi * 4.3) * 0.07;
                const gx = gx0 + jx, gy = gy0 + jy;
                const zG = P.fieldHeightAt(gx, gy);
                if (zG < zWater + 0.01) continue; // Don't grow grass underwater
                const sway = Math.sin(sim.simTime * windFreq + gx * 2.8 + gy * 2.1) * windAmp;
                let tiltX = sway * 0.7, tiltY = sway;
                // Real physical grass crushing/parting when the robot drives through!
                const dRx = gx - sim.x, dRy = gy - sim.y;
                const dR = Math.hypot(dRx, dRy);
                if (dR < 0.44) {
                  const bend = (1.0 - dR / 0.44) * 1.18;
                  const inv = dR > 0.02 ? (1.0 / dR) : 1.0;
                  tiltY += (dRx * inv) * bend;
                  tiltX -= (dRy * inv) * bend;
                }
                const hScale = gz.h * (0.85 + 0.30 * Math.abs(Math.sin(idxG * 3.7)));
                const wScale = 0.75 + 0.35 * Math.abs(Math.cos(idxG * 2.1));
                const gm = M.boxAt(I, gx, gy, zG - 0.010, wScale, wScale, hScale, tiltX, tiltY, idxG * 1.3);
                queuePart(meshes.grassTuft, gm, (idxG % 3 === 0) ? grassColAlt : grassCol, 0.02, 0.84, null, 0, null, false);
              }
            }
          }
        }
      } else {
        // Indoor Clinic / Lab / Dyno Tiled Floor + Base/Post1 Zones + Wet Patch (auto-hides when inspecting robot from underneath!)
        if (!underGround) {
          queuePart(meshes.floor, M.m4Trans(0.5, 0, -0.001), thermal ? [0.09,0.11,0.26,1] : (isSnow ? [0.88,0.92,0.97,1] : [0.96,0.96,0.97,1]), isRain ? 0.20 : 0.04, isRain ? 0.28 : 0.62, null, 0, thermal ? null : tex.floor, false);
          if (!thermal) {
            if (cfg.obsType !== 'tilt') {
              queuePart(meshes.flatBox, M.boxAt(I, bp.base.x, bp.base.y, bp.base.z + 0.002, 0.62, 0.62, 0.001), [1,1,1,1], 0.04, 0.65, null, 0, tex.zoneBase, false);
              queuePart(meshes.flatBox, M.boxAt(I, bp.post.x, bp.post.y, bp.post.z + 0.002, 0.58, 0.58, 0.001), [1,1,1,1], 0.04, 0.65, null, 0, tex.zonePost1, false);
            }
            // Glossy Freshly-Mopped Clinic Wet Floor Patch (μ = 0.22) + Yellow Folding A-Frame Caution Sign!
            if (cfg.obsType === 'clinic' && cfg.wetPatchEnabled && P.WET_PATCH) {
              const wp = P.WET_PATCH;
              const wx = (wp.x0 + wp.x1) * 0.5, wy = (wp.y0 + wp.y1) * 0.5;
              queuePart(meshes.flatBox, M.boxAt(I, wx, wy, 0.0018, wp.x1 - wp.x0, wp.y1 - wp.y0, 0.001), [1,1,1,1], 0.42, 0.08, null, 0.06, tex.wetFloor, false);
              const sx = wp.x0 - 0.14, sy = wp.y0 - 0.10;
              queuePart(meshes.bevBox, M.boxAt(I, sx, sy + 0.035, 0.16, 0.14, 0.012, 0.34,  0.22, 0, 0), [0.98,0.80,0.08,1], 0.08, 0.38, T_AMB, 0, null, true);
              queuePart(meshes.bevBox, M.boxAt(I, sx, sy - 0.035, 0.16, 0.14, 0.012, 0.34, -0.22, 0, 0), [0.98,0.80,0.08,1], 0.08, 0.38, T_AMB, 0, null, true);
              queuePart(meshes.flatBox, M.boxAt(I, sx, sy + 0.044, 0.19, 0.065, 0.003, 0.065, 0.22, 0, 0), [0.10,0.12,0.15,1], 0.1, 0.5, T_AMB, 0, null, false);
            }
          }
        }
      }

      // Smooth SolidWorks-style Exploded CAD View interpolation
      viewState.explode += (viewState.explodeTarget - viewState.explode) * 0.14;
      if (Math.abs(viewState.explode - viewState.explodeTarget) < 0.002) viewState.explode = viewState.explodeTarget;
      const exp = viewState.explode;
      const showInt = cut || exp > 0.03;

      // Active Nav2 A* Multi-Waypoint 3D Path Ribbon on Clinic Floor!
      if (MB.Slam && MB.Slam.activePath.length > 0 && !thermal) {
        const wps = MB.Slam.activePath;
        let prev = { x: sim.x, y: sim.y };
        for (let wi = 0; wi < wps.length; wi++) {
          const cur = wps[wi];
          const gx = (prev.x + cur.x) * 0.5, gy = (prev.y + cur.y) * 0.5;
          const gz = Math.max(P.terrainHeightAt(prev.x, prev.y), P.terrainHeightAt(cur.x, cur.y)) + 0.008;
          const segLen = Math.hypot(cur.x - prev.x, cur.y - prev.y);
          const ang = Math.atan2(cur.y - prev.y, cur.x - prev.x);
          if (segLen > 0.02) {
            queuePart(meshes.flatBox, M.boxAt(I, gx, gy, gz, segLen, 0.032, 0.004, 0, 0, ang), [0.14, 0.90, 0.48, 1], 0.1, 0.3, null, 0.85, null, false);
          }
          queuePart(meshes.cyl, M.boxAt(I, cur.x, cur.y, P.terrainHeightAt(cur.x, cur.y) + 0.010, 0.06, 0.06, 0.008), [0.22, 0.96, 0.58, 1], 0.1, 0.3, null, 0.90, null, false);
          prev = cur;
        }
        const lastWp = wps[wps.length - 1];
        const lgz = P.terrainHeightAt(lastWp.x, lastWp.y) + 0.012;
        queuePart(meshes.cyl, M.boxAt(I, lastWp.x, lastWp.y, lgz, 0.24, 0.24, 0.010), [0.66, 0.33, 0.97, 1], 0.1, 0.3, null, 0.90, null, false);
      }

      // Living 3D Clinic Characters (Nurse Anna at Post 1 + Walking Patient in Corridor — optional!)
      if (cfg.obsType === 'clinic' && cfg.showPeople && P.people) {
        for (const pe of P.people) {
          if (!pe.active) continue;
          const pm = M.m4Mul(M.m4Trans(pe.x, pe.y, pe.z), M.m4RotZ(pe.yaw));
          const isNurse = pe.role === 'nurse';
          const swing = isNurse ? 0 : Math.sin(pe.walkPhase) * 0.36;
          const skinC = [0.92, 0.76, 0.66, 1];
          const bodyT = 36.6;
          // Legs (animated gait for walking patient!)
          const legC = isNurse ? [0.16, 0.62, 0.68, 1] : [0.20, 0.28, 0.42, 1];
          queuePart(meshes.cyl, M.boxAt(pm,  Math.sin(swing)*0.12,  0.09, 0.38, 0.11, 0.11, 0.74, 0,  swing, 0), legC, 0.05, 0.80, bodyT - 4, 0, null, true);
          queuePart(meshes.cyl, M.boxAt(pm, -Math.sin(swing)*0.12, -0.09, 0.38, 0.11, 0.11, 0.74, 0, -swing, 0), legC, 0.05, 0.80, bodyT - 4, 0, null, true);
          // Shoes
          queuePart(meshes.bevBox, M.boxAt(pm,  Math.sin(swing)*0.22+0.03,  0.09, 0.04, 0.20, 0.10, 0.07), [0.92,0.94,0.97,1], 0.08, 0.70, T_AMB+4, 0, null, true);
          queuePart(meshes.bevBox, M.boxAt(pm, -Math.sin(swing)*0.22+0.03, -0.09, 0.04, 0.20, 0.10, 0.07), [0.92,0.94,0.97,1], 0.08, 0.70, T_AMB+4, 0, null, true);
          // Torso (White medical coat + teal scrubs for Nurse, casual navy jacket for Patient)
          const coatC = isNurse ? [0.95, 0.97, 0.99, 1] : [0.36, 0.46, 0.58, 1];
          queuePart(meshes.bevBox, M.boxAt(pm, 0, 0, 1.02, 0.24, 0.36, 0.56), coatC, 0.05, 0.78, bodyT - 2, 0, null, true);
          if (isNurse) {
            queuePart(meshes.flatBox, M.boxAt(pm, 0.122, 0, 1.04, 0.008, 0.14, 0.42), [0.14, 0.68, 0.72, 1], 0.05, 0.75, bodyT - 2, 0, null, false);
            queuePart(meshes.flatBox, M.boxAt(pm, 0.126, 0.10, 1.15, 0.005, 0.055, 0.08), [0.16, 0.52, 0.96, 1], 0.1, 0.4, bodyT - 2, 0.2, null, false);
          }
          // Arms
          queuePart(meshes.cyl, M.boxAt(pm, -Math.sin(swing)*0.10,  0.23, 1.02, 0.085, 0.085, 0.48, 0, -swing*0.7, 0), coatC, 0.05, 0.78, bodyT - 3, 0, null, true);
          queuePart(meshes.cyl, M.boxAt(pm,  Math.sin(swing)*0.10, -0.23, 1.02, 0.085, 0.085, 0.48, 0,  swing*0.7, 0), coatC, 0.05, 0.78, bodyT - 3, 0, null, true);
          // Neck + Head + Hair
          queuePart(meshes.cyl, M.boxAt(pm, 0, 0, 1.35, 0.09, 0.09, 0.09), skinC, 0.05, 0.65, bodyT, 0, null, true);
          queuePart(meshes.cyl, M.boxAt(pm, 0, 0, 1.48, 0.19, 0.19, 0.21), skinC, 0.05, 0.62, bodyT, 0, null, true);
          queuePart(meshes.cyl, M.boxAt(pm, -0.02, 0, 1.54, 0.20, 0.20, 0.13), isNurse ? [0.28,0.18,0.12,1] : [0.18,0.16,0.14,1], 0.06, 0.80, bodyT - 3, 0, null, true);
          // Glowing Face ID verification ring above Nurse when scanning/verified!
          if (isNurse && (sim.hri.faceScanPct > 0 || sim.hri.faceVerified)) {
            const fc = sim.hri.faceVerified ? [0.14, 0.96, 0.48, 1] : [0.22, 0.78, 1.0, 1];
            queuePart(meshes.cyl, M.boxAt(pm, 0, 0, 1.72, 0.26, 0.26, 0.014), fc, 0.1, 0.2, null, 0.95, null, false);
          }
        }
      }

      // Clinic Room Perimeter Walls & Realistic Medical Furniture (skip on open-air Mountain Proving Ground 'field'!)
      if (cfg.obsType !== 'field') {
        for (const cw of P.CLINIC_WALLS) {
          const cx = (cw.x0 + cw.x1) / 2, cy = (cw.y0 + cw.y1) / 2;
          const sx = cw.x1 - cw.x0, sy = cw.y1 - cw.y0;
          const wallH = (cw.x0 > 3.0) ? 0.95 : 0.34;
          queuePart(meshes.flatBox, M.boxAt(I, cx, cy, wallH / 2, sx, sy, wallH), thermal ? [0.08,0.10,0.22,1] : [0.84,0.88,0.92,1], 0.04, 0.80, null, 0, null, false);
          queuePart(meshes.flatBox, M.boxAt(I, cx, cy, 0.045, sx + 0.01, sy + 0.01, 0.09), thermal ? [0.06,0.08,0.18,1] : [0.30,0.35,0.43,1], 0.1, 0.65, null, 0, null, false);
          // Crisp hospital teal accent stripe along upper far wall
          if (cw.x0 > 3.0 && !thermal) {
            queuePart(meshes.flatBox, M.boxAt(I, cx - sx * 0.5 - 0.004, cy, 0.72, 0.008, sy - 0.08, 0.065), [0.08,0.62,0.68,1], 0.1, 0.45, null, 0.04, null, false);
          }
        }

        // Clinic Props (Detailed Medical Supply Cabinet with Red Cross, Nurse Reception Desk with Monitor, Post 1 Beacon)
        for (const pr of P.CLINIC_PROPS) {
          if (cfg.obsType !== 'clinic' && !(pr.tag === 'beacon' && cfg.obsType !== 'corridor' && cfg.obsType !== 'tilt' && cfg.obsType !== 'cliff' && cfg.obsType !== 'cobble')) continue;
          const cx = (pr.x0 + pr.x1) / 2, cy = (pr.y0 + pr.y1) / 2;
          const sx = pr.x1 - pr.x0, sy = pr.y1 - pr.y0;
          if (pr.tag === 'beacon') {
            queuePart(meshes.cyl, M.boxAt(I, cx, cy, pr.h / 2, sx * 0.6, sy * 0.6, pr.h), pr.color, 0.25, 0.40, T_AMB, 0.10, null, true);
            queuePart(meshes.cyl, M.boxAt(I, cx, cy, pr.h + 0.02, sx * 0.72, sy * 0.72, 0.04), [0.22,0.95,0.48,1], 0.1, 0.2, T_AMB+4, 0.85, null, false);
          } else if (pr.tag === 'cabinet') {
            queuePart(meshes.bevBox, M.boxAt(I, cx, cy, pr.h / 2, sx, sy, pr.h), thermal ? [0.10,0.12,0.26,1] : [0.92,0.95,0.98,1], 0.18, 0.48, T_AMB, 0, null, true);
            if (!thermal) {
              // Detailed medical supply doors with glass shelves & red cross on facing side!
              queuePart(meshes.flatBox, M.boxAt(I, cx, pr.y0 - 0.003, pr.h / 2, sx * 0.94, 0.006, pr.h * 0.94), [1,1,1,1], 0.14, 0.36, null, 0, tex.clinicCabinet, false);
              queuePart(meshes.flatBox, M.boxAt(I, cx, pr.y1 + 0.003, pr.h / 2, sx * 0.94, 0.006, pr.h * 0.94), [1,1,1,1], 0.14, 0.36, null, 0, tex.clinicCabinet, false);
            }
          } else if (pr.tag === 'desk') {
            // Nurse reception desk body + clean laminated top + glowing EHR monitor & keyboard!
            queuePart(meshes.bevBox, M.boxAt(I, cx, cy, pr.h / 2 - 0.02, sx * 0.94, sy * 0.92, pr.h - 0.04), thermal ? [0.10,0.12,0.26,1] : [0.84,0.88,0.92,1], 0.12, 0.56, T_AMB, 0, null, true);
            queuePart(meshes.bevBox, M.boxAt(I, cx, cy, pr.h - 0.018, sx + 0.03, sy + 0.03, 0.036), thermal ? [0.12,0.14,0.28,1] : [0.76,0.68,0.56,1], 0.08, 0.44, T_AMB, 0, null, true);
            if (!thermal) {
              // Medical PC Monitor on stand + glowing cyan patient chart display + keyboard
              queuePart(meshes.cyl, M.boxAt(I, cx, cy, pr.h + 0.06, 0.036, 0.036, 0.12), [0.18,0.20,0.24,1], 0.65, 0.35, null, 0, null, true);
              queuePart(meshes.bevBox, M.boxAt(I, cx, cy, pr.h + 0.24, 0.028, 0.44, 0.28, 0, -0.08, 0), [0.12,0.14,0.18,1], 0.30, 0.36, null, 0, null, true);
              queuePart(meshes.flatBox, M.boxAt(I, cx - 0.016, cy, pr.h + 0.24, 0.004, 0.40, 0.24, 0, -0.08, 0), [0.14,0.72,0.94,1], 0.10, 0.20, null, 0.65, null, false);
              queuePart(meshes.flatBox, M.boxAt(I, cx - 0.16, cy, pr.h + 0.012, 0.12, 0.32, 0.016), [0.14,0.16,0.20,1], 0.15, 0.52, null, 0, null, false);
            }
          } else {
            queuePart(meshes.bevBox, M.boxAt(I, cx, cy, pr.h / 2, sx, sy, pr.h), thermal ? [0.10,0.12,0.26,1] : pr.color, 0.15, 0.60, T_AMB, 0, null, true);
          }
        }
      }

      // 2. Solid 3D Concrete Obstacles + 6-Wheel Chassis Roller Dynamometer (skip box blocks on 'field' where sculpted boulders render!)
      const blocks = P.getObstacleBlocks();
      const defObsC = thermal ? [0.14,0.16,0.36,1] : (sim.bellyHit ? [0.74,0.34,0.34,1] : [0.58,0.61,0.66,1]);
      const strC = [0.95,0.64,0.06,1];
      if (cfg.obsType !== 'field') {
        for (const b of blocks) {
          const cx = (b.x0 + b.x1) / 2, cy = (b.y0 + b.y1) / 2;
          const sx = b.x1 - b.x0, sy = b.y1 - b.y0;
          const col = thermal ? [0.14,0.16,0.36,1] : (b.color || defObsC);
          queuePart(meshes.bevBox, M.boxAt(I, cx, cy, b.h / 2, sx, sy, b.h), col, b.dyno ? 0.45 : 0.05, b.dyno ? 0.50 : 0.82, T_AMB, 0, null, true);
          if (b.stripe && !thermal) {
            queuePart(meshes.flatBox, M.boxAt(I, b.x0 + 0.015, cy, b.h - 0.003, 0.024, sy - 0.01, 0.008), strC, 0.05, 0.45, null, 0, null, false);
          }
        }
      }

      if (cfg.obsType === 'dyno') {
        const dg = P.DYNO_GEO;
        const dyno = sim.dyno;
        // Yellow industrial safety side rails along ramp & roller deck
        for (const s of [1, -1]) {
          queuePart(meshes.bevBox, M.boxAt(I, 0.87, s * (dg.halfW + 0.02), dg.deckH + 0.015, 1.28, 0.04, 0.04), [0.95, 0.68, 0.08, 1], 0.35, 0.38, T_AMB, 0, null, true);
          // Hydraulic tie-down anchor bollards (glow green when locked, amber when open)
          const lockCol = dyno.locked ? [0.14, 0.90, 0.44, 1] : [0.95, 0.62, 0.08, 1];
          queuePart(meshes.cyl, M.boxAt(I, dg.xCenter + 0.54, s * 0.44, dg.deckH + 0.07, 0.042, 0.042, 0.14), [0.18,0.20,0.25,1], 0.5, 0.4, T_AMB, 0, null, true);
          queuePart(meshes.cyl, M.boxAt(I, dg.xCenter + 0.54, s * 0.44, dg.deckH + 0.145, 0.036, 0.036, 0.016), lockCol, 0.1, 0.2, T_AMB, 0.9, null, false);
          queuePart(meshes.cyl, M.boxAt(I, dg.xCenter - 0.52, s * 0.44, dg.deckH + 0.07, 0.042, 0.042, 0.14), [0.18,0.20,0.25,1], 0.5, 0.4, T_AMB, 0, null, true);
          queuePart(meshes.cyl, M.boxAt(I, dg.xCenter - 0.52, s * 0.44, dg.deckH + 0.145, 0.036, 0.036, 0.016), lockCol, 0.1, 0.2, T_AMB, 0.9, null, false);
        }

        // 6 Pairs of Spinning Knurled Steel Dyno Rollers directly beneath all 6 wheels!
        for (let i = 0; i < 6; i++) {
          const side = i < 3 ? 0 : 1, wi = i % 3;
          const rxCenter = dg.xCenter + C.WX[wi];
          const ryCenter = dg.yCenter + C.WY_SIDE[side];
          const drumRot = dyno.drumRot[i];
          const drumTemp = T_AMB + (cfg.dynoLoadPct * 0.35) * Math.min(1, Math.abs(dyno.drumOmega[i]) / 8);
          // Recessed dark steel roller pit
          queuePart(meshes.flatBox, M.boxAt(I, rxCenter, ryCenter, dg.deckH + 0.001, 0.19, 0.14, 0.004), [0.05,0.06,0.08,1], 0.3, 0.7, T_AMB, 0, null, false);
          for (const dOff of [-dg.drumPairHalfGap, dg.drumPairHalfGap]) {
            const dM = M.m4Mul(M.m4Mul(M.m4Trans(rxCenter + dOff, ryCenter, dg.deckH - 0.016), M.m4RotX(Math.PI / 2)), M.m4RotZ(drumRot));
            // Machined steel drum body
            queuePart(meshes.cyl, M.m4Mul(dM, M.m4Scale(dg.drumR * 2, dg.drumR * 2, 0.125)), [0.76,0.80,0.86,1], 0.92, 0.22, drumTemp, 0, null, true);
            // High-contrast knurled black/orange spin indicator bar so rotation is crystal clear!
            queuePart(meshes.flatBox, M.m4Mul(dM, M.m4Mul(M.m4Trans(dg.drumR * 0.96, 0, 0), M.m4Scale(0.005, 0.014, 0.122))), [0.96,0.52,0.08,1], 0.2, 0.4, drumTemp, 0.35, null, false);
            queuePart(meshes.flatBox, M.m4Mul(dM, M.m4Mul(M.m4Trans(-dg.drumR * 0.96, 0, 0), M.m4Scale(0.005, 0.014, 0.122))), [0.08,0.10,0.14,1], 0.2, 0.4, drumTemp, 0, null, false);
          }
          // Eddy-current electromagnetic brake coil housing next to roller pair
          queuePart(meshes.cyl, M.boxAt(I, rxCenter, ryCenter + (side===0?0.105:-0.105), dg.deckH - 0.01, 0.064, 0.064, 0.036, Math.PI/2, 0, 0), [0.72,0.22,0.12,1], 0.65, 0.32, drumTemp + 8, cfg.dynoLoadPct > 40 ? 0.15 : 0, null, true);
        }

        // Taut orange ratchet tie-down straps when robot is LOCKED onto dyno!
        if (dyno.locked) {
          const chNow = M.chassisMatrix(sim.x, sim.y, sim.z, sim.yaw, sim.pitch, sim.roll);
          for (const s of [1, -1]) {
            const pF1 = [dg.xCenter + 0.54, s * 0.44, dg.deckH + 0.12];
            const pF2 = M.m4Pt(chNow, [0.22, s * 0.18, 0.01]);
            const pR1 = [dg.xCenter - 0.52, s * 0.44, dg.deckH + 0.12];
            const pR2 = M.m4Pt(chNow, [-0.24, s * 0.18, 0.01]);
            for (const [a, b] of [[pF1, pF2], [pR1, pR2]]) {
              let dx = b[0]-a[0], dy = b[1]-a[1], dz = b[2]-a[2], len = Math.hypot(dx,dy,dz)||0.01;
              dx/=len; dy/=len; dz/=len;
              let rx=0,ry=0,rz=1; if (Math.abs(dz)>0.9) { rx=1; ry=0; rz=0; }
              let ux=dy*rz-dz*ry, uy=dz*rx-dx*rz, uz=dx*ry-dy*rx, ul=Math.hypot(ux,uy,uz)||1; ux/=ul;uy/=ul;uz/=ul;
              const vx=uy*dz-uz*dy, vy=uz*dx-ux*dz, vz=ux*dy-uy*dx;
              const sm = new Float32Array([dx*len,dy*len,dz*len,0, vx*0.014,vy*0.014,vz*0.014,0, ux*0.005,uy*0.005,uz*0.005,0, (a[0]+b[0])/2,(a[1]+b[1])/2,(a[2]+b[2])/2,1]);
              queuePart(meshes.flatBox, sm, [0.96,0.42,0.08,1], 0.05, 0.6, T_AMB, 0.12, null, false);
            }
          }
        }

        // Standing 3D Dyno Diagnostic Monitor Tower right beside the roller stand!
        const monX = 1.28, monY = -0.92;
        queuePart(meshes.bevBox, M.boxAt(I, monX, monY, 0.025, 0.30, 0.24, 0.05), [0.16,0.19,0.24,1], 0.4, 0.45, T_AMB, 0, null, true);
        queuePart(meshes.cyl, M.boxAt(I, monX, monY, 0.38, 0.048, 0.048, 0.72), [0.22,0.26,0.32,1], 0.65, 0.35, T_AMB, 0, null, true);
        const scrM = M.m4Mul(M.m4Trans(monX, monY, 0.80), M.m4RotZ(0.42));
        queuePart(meshes.bevBox, M.boxAt(scrM, 0, 0, 0, 0.05, 0.56, 0.36), [0.12,0.14,0.18,1], 0.35, 0.40, T_AMB+6, 0, null, true);
        queuePart(meshes.flatBox, M.boxAt(scrM, -0.028, 0, 0, 0.004, 0.52, 0.32), [1,1,1,1], 0.05, 0.20, null, 0.88, tex.dynoScreen, false);
      }

      // ==================== 3D TEST RIG 1: ISO HYDRAULIC TILT TABLE (0°–45° ROLL / PITCH) ====================
      if (cfg.obsType === 'tilt' && P.TILT_GEO && P.lab) {
        const tg = P.TILT_GEO, tl = P.lab.tilt;
        const rad = (tl.angleDeg * Math.PI) / 180;
        const isRoll = tl.mode === 'roll';
        // Heavy welded dark-steel ground base frame & twin structural A-frame pivot pedestals
        queuePart(meshes.bevBox, M.boxAt(I, 0, 0, 0.022, 1.48, 1.26, 0.044), [0.16,0.18,0.22,1], 0.55, 0.44, T_AMB, 0, null, true);
        if (isRoll) {
          for (const px of [-0.66, 0.66]) {
            queuePart(meshes.bevBox, M.boxAt(I, px, 0, tg.zPivot * 0.5, 0.075, 0.16, tg.zPivot - 0.02), [0.20,0.23,0.28,1], 0.60, 0.40, T_AMB, 0, null, true);
            queuePart(meshes.cyl,    M.boxAt(I, px, 0, tg.zPivot - 0.02, 0.09, 0.09, 0.085, 0, Math.PI/2, 0), [0.95,0.68,0.08,1], 0.45, 0.36, T_AMB, 0, null, true);
          }
          queuePart(meshes.cyl, M.boxAt(I, 0, 0, tg.zPivot - 0.02, 0.048, 0.048, 1.42, 0, Math.PI/2, 0), C_STL, 0.94, 0.16, T_AMB, 0, null, true);
        } else {
          for (const py of [-0.58, 0.58]) {
            queuePart(meshes.bevBox, M.boxAt(I, 0, py, tg.zPivot * 0.5, 0.16, 0.075, tg.zPivot - 0.02), [0.20,0.23,0.28,1], 0.60, 0.40, T_AMB, 0, null, true);
            queuePart(meshes.cyl,    M.boxAt(I, 0, py, tg.zPivot - 0.02, 0.09, 0.09, 0.085, Math.PI/2, 0, 0), [0.95,0.68,0.08,1], 0.45, 0.36, T_AMB, 0, null, true);
          }
          queuePart(meshes.cyl, M.boxAt(I, 0, 0, tg.zPivot - 0.02, 0.048, 0.048, 1.24, Math.PI/2, 0, 0), C_STL, 0.94, 0.16, T_AMB, 0, null, true);
        }
        // Rotating Steel Tilt Platform (exact geometric lockstep with tiltHeightAt & robot roll/pitch!)
        const mTilt = M.m4Mul(M.m4Trans(0, 0, tg.zPivot), isRoll ? M.m4RotX(rad) : M.m4RotY(-rad));
        queuePart(meshes.bevBox,  M.boxAt(mTilt, 0, 0, -0.024, tg.halfX * 2, tg.halfY * 2, 0.046), [0.22,0.25,0.30,1], 0.65, 0.38, T_AMB, 0, null, true);
        queuePart(meshes.flatBox, M.boxAt(mTilt, 0, 0,  0.000, tg.halfX * 1.94, tg.halfY * 1.94, 0.004), [1,1,1,1], 0.08, 0.72, T_AMB, 0, thermal ? null : tex.tiltDeck, false);
        // Perimeter hazard trim + low downhill rubber wheel-chock bar + padded safety catch rail!
        if (!thermal) {
          queuePart(meshes.flatBox, M.boxAt(mTilt,  tg.halfX + 0.002, 0, -0.024, 0.006, tg.halfY * 2, 0.042), [1,1,1,1], 0.10, 0.50, null, 0, tex.hazardStripe, false);
          queuePart(meshes.flatBox, M.boxAt(mTilt, -tg.halfX - 0.002, 0, -0.024, 0.006, tg.halfY * 2, 0.042), [1,1,1,1], 0.10, 0.50, null, 0, tex.hazardStripe, false);
          queuePart(meshes.flatBox, M.boxAt(mTilt, 0,  tg.halfY + 0.002, -0.024, tg.halfX * 2, 0.006, 0.042), [1,1,1,1], 0.10, 0.50, null, 0, tex.hazardStripe, false);
          queuePart(meshes.flatBox, M.boxAt(mTilt, 0, -tg.halfY - 0.002, -0.024, tg.halfX * 2, 0.006, 0.042), [1,1,1,1], 0.10, 0.50, null, 0, tex.hazardStripe, false);
        }
        if (isRoll) {
          // Low 18 mm rubber tire chock along downhill right tire line + padded downhill safety catch bar
          queuePart(meshes.bevBox, M.boxAt(mTilt, 0, -0.34, 0.012, 0.78, 0.026, 0.020), [0.08,0.09,0.11,1], 0.06, 0.85, T_AMB, 0, null, true);
          queuePart(meshes.cyl,    M.boxAt(mTilt, 0, -0.58, 0.20, 0.032, 0.032, 1.32, 0, Math.PI/2, 0), [0.95,0.68,0.08,1], 0.35, 0.40, T_AMB, 0, null, true);
          for (const px of [-0.58, 0.58]) queuePart(meshes.cyl, M.boxAt(mTilt, px, -0.58, 0.10, 0.028, 0.028, 0.22), [0.20,0.22,0.26,1], 0.65, 0.35, T_AMB, 0, null, true);
        } else {
          queuePart(meshes.bevBox, M.boxAt(mTilt, -0.36, 0, 0.012, 0.026, 0.72, 0.020), [0.08,0.09,0.11,1], 0.06, 0.85, T_AMB, 0, null, true);
          queuePart(meshes.cyl,    M.boxAt(mTilt, -0.66, 0, 0.20, 0.032, 0.032, 1.12, Math.PI/2, 0, 0), [0.95,0.68,0.08,1], 0.35, 0.40, T_AMB, 0, null, true);
          for (const py of [-0.48, 0.48]) queuePart(meshes.cyl, M.boxAt(mTilt, -0.66, py, 0.10, 0.028, 0.028, 0.22), [0.20,0.22,0.26,1], 0.65, 0.35, T_AMB, 0, null, true);
        }
        // Twin Telescoping Hydraulic Lift Cylinders dynamically connecting base frame to underside of lifting side!
        const ramPairs = isRoll
          ? [[[-0.36, 0.44, 0.05], M.m4Pt(mTilt, [-0.36, 0.44, -0.04])], [[0.36, 0.44, 0.05], M.m4Pt(mTilt, [0.36, 0.44, -0.04])]]
          : [[[0.48, -0.34, 0.05], M.m4Pt(mTilt, [0.48, -0.34, -0.04])], [[0.48, 0.34, 0.05], M.m4Pt(mTilt, [0.48, 0.34, -0.04])]];
        for (const [p0, p1] of ramPairs) {
          const dx = p1[0] - p0[0], dy = p1[1] - p0[1], dz = p1[2] - p0[2];
          const len = Math.hypot(dx, dy, dz) || 0.1;
          const rotY = Math.acos(M.clamp(dz / len, -1, 1)), rotZ = Math.atan2(dy, dx);
          // Lower hydraulic yellow cylinder barrel
          const bLen = Math.min(0.46, len * 0.62);
          queuePart(meshes.cyl, M.boxAt(I, p0[0] + dx * (bLen / (2 * len)), p0[1] + dy * (bLen / (2 * len)), p0[2] + dz * (bLen / (2 * len)), 0.068, 0.068, bLen, 0, rotY, rotZ), [0.92,0.62,0.06,1], 0.48, 0.34, T_AMB + tl.hydraulicFlow * 8, 0, null, true);
          // Upper chrome telescoping piston rod
          queuePart(meshes.cyl, M.boxAt(I, (p0[0] + p1[0]) * 0.5, (p0[1] + p1[1]) * 0.5, (p0[2] + p1[2]) * 0.5, 0.036, 0.036, len, 0, rotY, rotZ), C_STL, 0.96, 0.12, T_AMB, 0, null, true);
        }
      }

      // ==================== 3D TEST RIG 2: CLIFF EDGE & STAIRWELL LANDING ====================
      if (cfg.obsType === 'cliff' && P.CLIFF_GEO) {
        const cg = P.CLIFF_GEO;
        // High-contrast ISO yellow-black cliff edge warning strip right at x = 1.05 m!
        if (!thermal) {
          queuePart(meshes.flatBox, M.boxAt(I, cg.edgeX - 0.045, 0, cg.deckH + 0.002, 0.09, cg.halfY * 1.98, 0.003), [1,1,1,1], 0.08, 0.52, null, 0, tex.hazardStripe, false);
          // Glowing red laser cliff-edge indicator line
          const clAl = sim.sensors && sim.sensors.cliff && sim.sensors.cliff.alarm;
          queuePart(meshes.flatBox, M.boxAt(I, cg.edgeX + 0.002, 0, cg.deckH + 0.004, 0.010, cg.halfY * 1.98, 0.004), clAl ? [1.0,0.16,0.14,1] : [0.98,0.68,0.08,1], 0.1, 0.2, null, clAl ? 0.98 : 0.45, null, false);
        }
        // Stainless-steel hospital stairwell guardrails along both sides of elevated landing!
        for (const s of [1, -1]) {
          const ry = s * (cg.halfY - 0.025);
          queuePart(meshes.cyl, M.boxAt(I, -0.25, ry, cg.deckH + 0.42, 0.026, 0.026, 2.55, 0, Math.PI/2, 0), C_STL, 0.92, 0.18, T_AMB, 0, null, true);
          queuePart(meshes.cyl, M.boxAt(I, -0.25, ry, cg.deckH + 0.22, 0.016, 0.016, 2.55, 0, Math.PI/2, 0), C_STL, 0.90, 0.22, T_AMB, 0, null, false);
          for (const px of [-1.45, -0.60, 0.22, 1.00]) {
            queuePart(meshes.cyl, M.boxAt(I, px, ry, cg.deckH + 0.21, 0.028, 0.028, 0.44), C_STL, 0.92, 0.18, T_AMB, 0, null, true);
          }
        }
      }

      // ==================== 3D TEST RIG 3: NARROW HOSPITAL CORRIDOR (114 cm) + AUTOMATED 76 cm ELEVATOR ====================
      if (cfg.obsType === 'corridor' && P.CORRIDOR_GEO && P.lab) {
        const g = P.CORRIDOR_GEO, cr = P.lab.corridor;
        const cws = P.getCorridorWalls();
        for (let i = 0; i < cws.length; i++) {
          const w = cws[i];
          const cx = (w.x0 + w.x1) * 0.5, cy = (w.y0 + w.y1) * 0.5;
          const sx = w.x1 - w.x0, sy = w.y1 - w.y0;
          if (w.tag === 'elevDoor') {
            queuePart(meshes.bevBox, M.boxAt(I, cx, cy, w.h * 0.5, sx, sy, w.h), thermal ? [0.16,0.20,0.34,1] : [1,1,1,1], 0.85, 0.24, T_AMB, 0, thermal ? null : tex.elevDoor, true);
          } else if (w.tag === 'portal') {
            queuePart(meshes.bevBox, M.boxAt(I, cx, cy, w.h * 0.5, sx, sy, w.h), thermal ? [0.14,0.18,0.32,1] : [0.74,0.79,0.86,1], 0.88, 0.22, T_AMB, 0, null, true);
          } else if (w.tag === 'cabinWall') {
            queuePart(meshes.flatBox, M.boxAt(I, cx, cy, w.h * 0.5, sx, sy, w.h), thermal ? [0.10,0.14,0.28,1] : [0.68,0.73,0.80,1], 0.72, 0.30, T_AMB, 0, null, true);
          } else {
            queuePart(meshes.flatBox, M.boxAt(I, cx, cy, w.h * 0.5, sx, sy, w.h), thermal ? [0.09,0.11,0.24,1] : [0.88,0.91,0.94,1], 0.06, 0.76, T_AMB, 0, null, true);
            if (!thermal) {
              // Teal hospital accent band + dark rubber crash rail along corridor walls
              const inY = cy > 0 ? w.y0 - 0.006 : w.y1 + 0.006;
              queuePart(meshes.flatBox, M.boxAt(I, cx, inY, 0.82, sx - 0.02, 0.010, 0.065), [0.08,0.62,0.68,1], 0.1, 0.42, null, 0.05, null, false);
              queuePart(meshes.bevBox,  M.boxAt(I, cx, inY, 0.28, sx - 0.02, 0.024, 0.045), [0.16,0.18,0.22,1], 0.12, 0.62, null, 0, null, false);
            }
          }
        }
        // Stainless Elevator Portal Header Beam + Live Illuminated Door Status Indicator + Wall Call Panel + Cabin Handrail!
        const dCol = cr.doorOpen > 0.88 ? [0.14,0.96,0.48,1] : (cr.doorMoving ? [0.98,0.72,0.12,1] : [0.98,0.22,0.20,1]);
        queuePart(meshes.bevBox,  M.boxAt(I, (g.xPortal + g.xPortalEnd) * 0.5, 0, g.wallH + 0.09, 0.19, 1.68, 0.18), [0.74,0.79,0.86,1], 0.88, 0.22, T_AMB, 0, null, true);
        queuePart(meshes.flatBox, M.boxAt(I, g.xPortal - 0.008, 0, g.wallH + 0.09, 0.014, 0.44, 0.055), dCol, 0.1, 0.2, null, 0.95, null, false);
        // Illuminated elevator call button plate on left portal jamb
        queuePart(meshes.bevBox,  M.boxAt(I, g.xPortal - 0.008, 0.48, 0.68, 0.016, 0.08, 0.16), [0.16,0.18,0.22,1], 0.55, 0.35, T_AMB, 0, null, false);
        queuePart(meshes.cyl,     M.boxAt(I, g.xPortal - 0.018, 0.48, 0.70, 0.026, 0.026, 0.008, 0, Math.PI/2, 0), dCol, 0.1, 0.2, null, 0.92, null, false);
        // Interior elevator stainless handrail + bright green floor docking target
        queuePart(meshes.cyl, M.boxAt(I, g.xCabinEnd - 0.05, 0, 0.62, 0.026, 0.026, 1.08, Math.PI/2, 0, 0), C_STL, 0.95, 0.14, T_AMB, 0, null, false);
        if (!thermal) {
          queuePart(meshes.flatBox, M.boxAt(I, 1.92, 0, 0.003, 0.64, 0.58, 0.002), [0.12,0.78,0.44,1], 0.08, 0.55, null, 0.22, null, false);
          queuePart(meshes.flatBox, M.boxAt(I, (g.xPortal + g.xPortalEnd) * 0.5, 0, 0.003, 0.14, 0.76, 0.003), C_ALU, 0.90, 0.25, null, 0, null, false);
        }
      }

      // ==================== 3D TEST RIG 4: COBBLESTONE & WASHBOARD VIBRATION SHAKER ====================
      if (cfg.obsType === 'cobble') {
        // Side containment curbs with hazard striping along 3.6 m vibration lane (x in [-0.95, 2.55])
        for (const s of [1, -1]) {
          queuePart(meshes.bevBox, M.boxAt(I, 0.80, s * 0.67, 0.028, 3.60, 0.06, 0.056), thermal ? [0.12,0.15,0.28,1] : [0.22,0.25,0.30,1], 0.35, 0.55, T_AMB, 0, null, true);
          if (!thermal) {
            queuePart(meshes.flatBox, M.boxAt(I, 0.80, s * 0.67, 0.058, 3.58, 0.052, 0.003), [1,1,1,1], 0.08, 0.50, null, 0, tex.hazardStripe, false);
          }
        }
        // Zone 1: Hospital Expansion-Joint Tile Ridges (x in [-0.85, +0.25])
        for (let rx = -0.82; rx <= 0.24; rx += 0.36) {
          queuePart(meshes.bevBox, M.boxAt(I, rx, 0, 0.006, 0.055, 1.24, 0.012), [0.52,0.56,0.62,1], 0.55, 0.42, T_AMB, 0, null, false);
        }
        // Zone 2: Asymmetric Staggered Belgian Granite Cobblestones (x in [+0.25, +1.45])
        queuePart(meshes.flatBox, M.boxAt(I, 0.85, 0, 0.006, 1.20, 1.24, 0.012), thermal ? [0.14,0.16,0.32,1] : [1,1,1,1], 0.08, 0.84, T_AMB, 0, thermal ? null : tex.cobbleStone, false);
        for (let ix = 0; ix < 6; ix++) {
          const bxC = 0.33 + ix * 0.20;
          for (const [syC, offC] of [[0.30, 0.0], [-0.30, 0.10], [0.0, 0.05]]) {
            queuePart(meshes.bevBox, M.boxAt(I, bxC + offC, syC, 0.012, 0.13, 0.24, 0.022), thermal ? [0.15,0.18,0.34,1] : [0.54,0.53,0.51,1], 0.08, 0.86, T_AMB, 0, null, false);
          }
        }
        // Zone 3: Sinusoidal Concrete Washboard Ribs (x in [+1.45, +2.45])
        for (let wx = 1.61; wx <= 2.40; wx += 0.32) {
          queuePart(meshes.cyl, M.boxAt(I, wx, 0, 0.008, 0.048, 0.048, 1.24, Math.PI/2, 0, 0), thermal ? [0.14,0.16,0.34,1] : [0.58,0.60,0.64,1], 0.12, 0.78, T_AMB, 0, null, false);
        }
      }

      // 3. Robot 6-DOF Chassis World Matrix + Smooth SolidWorks Exploded Assembly Layer Matrices!
      const chM = M.chassisMatrix(sim.x, sim.y, sim.z, sim.yaw, sim.pitch, sim.roll);
      const mHull   = exp > 0.001 ? M.m4Mul(chM, M.m4Trans(0, 0, -0.13 * exp)) : chM;
      const mDeck   = exp > 0.001 ? M.m4Mul(chM, M.m4Trans(0, 0,  0.13 * exp)) : chM;
      const mRpi    = exp > 0.001 ? M.m4Mul(chM, M.m4Trans(0, 0,  0.17 * exp)) : chM;
      const mPlates = exp > 0.001 ? M.m4Mul(chM, M.m4Trans(0, 0,  0.27 * exp)) : chM;
      const mMast   = exp > 0.001 ? M.m4Mul(chM, M.m4Trans(0, 0,  0.21 * exp)) : chM;
      const mLidar  = exp > 0.001 ? M.m4Mul(chM, M.m4Trans(0, 0,  0.29 * exp)) : chM;
      const mBox    = exp > 0.001 ? M.m4Mul(chM, M.m4Trans(0, 0,  0.26 * exp)) : chM;
      const mVials  = exp > 0.001 ? M.m4Mul(chM, M.m4Trans(0, 0,  0.39 * exp)) : chM;
      const mLidExp = exp > 0.001 ? M.m4Mul(chM, M.m4Trans(0, 0,  0.52 * exp)) : chM;

      // Subtle cyan vertical CAD assembly axis lines during Exploded View!
      if (exp > 0.08 && !thermal) {
        for (const [ax, ay] of [[-0.085, 0], [0.168, -0.055], [0.145, 0.075]]) {
          queuePart(meshes.cyl, M.boxAt(chM, ax, ay, 0.22 * exp + 0.14, 0.0025, 0.0025, 0.65 * exp), [0.22, 0.78, 1.0, 1], 0.1, 0.2, null, 0.85, null, false);
        }
      }

      // Exact 1:1 Rear 40×40×10 mm 12V DC Brushless Exhaust Fan (reusable for Left & Right symmetrical rear cooling bays!)
      function queueRearFan4010(parentM, xCenter, fy, fz, fanAng, rpmVal) {
        const rpmT = T_AMB + 6 + (rpmVal || 0) * 0.0012;
        // 40×40×10 mm open square PBT shroud frame (4 perimeter walls around circular airflow tunnel!)
        queuePart(meshes.bevBox, M.boxAt(parentM, xCenter, fy, fz + 0.0185, 0.010, 0.040, 0.0035), [0.10,0.11,0.14,1], 0.18, 0.48, rpmT, 0, null, true, 'fanRear');
        queuePart(meshes.bevBox, M.boxAt(parentM, xCenter, fy, fz - 0.0185, 0.010, 0.040, 0.0035), [0.10,0.11,0.14,1], 0.18, 0.48, rpmT, 0, null, true, 'fanRear');
        queuePart(meshes.bevBox, M.boxAt(parentM, xCenter, fy + 0.0185, fz, 0.010, 0.0035, 0.040), [0.10,0.11,0.14,1], 0.18, 0.48, rpmT, 0, null, true, 'fanRear');
        queuePart(meshes.bevBox, M.boxAt(parentM, xCenter, fy - 0.0185, fz, 0.010, 0.0035, 0.040), [0.10,0.11,0.14,1], 0.18, 0.48, rpmT, 0, null, true, 'fanRear');
        // 4 corner mounting ears + black rubber anti-vibration pads + M3 stainless hex socket bolts
        for (const [cyF, czF] of [[-0.016,-0.016],[0.016,-0.016],[-0.016,0.016],[0.016,0.016]]) {
          queuePart(meshes.bevBox, M.boxAt(parentM, xCenter, fy + cyF, fz + czF, 0.011, 0.008, 0.008), [0.08,0.09,0.11,1], 0.14, 0.55, rpmT, 0, null, false, 'fanRear');
          queuePart(meshes.cyl, M.boxAt(parentM, xCenter - 0.0062, fy + cyF, fz + czF, 0.0042, 0.0042, 0.003, 0, Math.PI/2, 0), C_STL, 0.95, 0.16, rpmT, 0, null, false, 'fanRear');
          queuePart(meshes.cyl, M.boxAt(parentM, xCenter + 0.0058, fy + cyF, fz + czF, 0.0040, 0.0040, 0.002, 0, Math.PI/2, 0), C_STL, 0.95, 0.16, rpmT, 0, null, false, 'fanRear');
        }
        // 4 diagonal rear stator support struts (exhaust side)
        for (let si = 0; si < 4; si++) {
          const sa = (si / 4) * Math.PI * 2 + Math.PI / 4;
          queuePart(meshes.flatBox, M.boxAt(parentM, xCenter - 0.0042, fy + Math.cos(sa)*0.011, fz + Math.sin(sa)*0.011, 0.0018, 0.014, 0.0022, sa, 0, 0), [0.11,0.12,0.15,1], 0.18, 0.50, rpmT, 0, null, false, 'fanRear');
        }
        // Central brushless motor hub (Ø16×9 mm) + authentic printed 4010-12V 6500RPM hub label!
        queuePart(meshes.cyl, M.boxAt(parentM, xCenter, fy, fz, 0.0155, 0.0155, 0.0095, 0, Math.PI/2, 0), [0.07,0.08,0.10,1], 0.22, 0.40, rpmT + 3, 0, null, true, 'fanRear');
        queuePart(meshes.flatBox, M.boxAt(parentM, xCenter - 0.0050, fy, fz, 0.0010, 0.0135, 0.0135), [1,1,1,1], 0.16, 0.36, rpmT + 3, 0.05, tex.fanLabel, false, 'fanRear');
        queuePart(meshes.flatBox, M.boxAt(parentM, xCenter + 0.0050, fy, fz, 0.0010, 0.0125, 0.0125), [1,1,1,1], 0.16, 0.36, rpmT + 3, 0.05, tex.fanLabel, false, 'fanRear');
        // 7 pitched aerodynamic impeller blades spinning at exact physical fanAng!
        const ang = fanAng || 0.4;
        for (let fb = 0; fb < 7; fb++) {
          const ba = ang + (fb / 7) * Math.PI * 2;
          const byB = fy + Math.cos(ba) * 0.0122;
          const bzB = fz + Math.sin(ba) * 0.0122;
          queuePart(meshes.flatBox, M.boxAt(parentM, xCenter + 0.0008, byB, bzB, 0.0058, 0.0112, 0.0026, ba + 0.42, 0.28, 0), [0.17,0.19,0.23,1], 0.18, 0.46, rpmT, 0, null, false, 'fanRear');
        }
        // Smooth Real-Life 40×40 mm Welded Chrome Wire Finger Guard (3 smooth circular torus rings + 4 diagonal ribs + 4 M3 mounting eyelets!)
        const guardM = M.m4Mul(parentM, M.m4Trans(xCenter - 0.0080, fy, fz));
        queuePart(meshes.fanGuard40, guardM, C_STL, 0.96, 0.12, T_AMB+4, 0, null, false, 'fanRear');
      }

      // CNC Laser-Punched 2.0 mm Sheet-Metal Rear Wall (with 2× TRUE Ø38 mm Circular Through-Holes for Symmetrical Dual 4010 Fans!)
      function queuePunchedRearWall(parentM, xWall) {
        // Bottom full-width strip (z in [-0.0635, -0.0070], holds laser nameplate & lower M4 bolts)
        queuePart(meshes.bevBox, M.boxAt(parentM, xWall,  0.000, -0.03525, 0.0020, 0.340, 0.0565), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        // Top full-width strip (z in [+0.0370, +0.0585], holds upper M4 bolts)
        queuePart(meshes.bevBox, M.boxAt(parentM, xWall,  0.000,  0.04775, 0.0020, 0.340, 0.0215), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        // Center pillar between Fan L & Fan R (y in [-0.080, +0.080], holds centered E-STOP!)
        queuePart(meshes.bevBox, M.boxAt(parentM, xWall,  0.000,  0.01500, 0.0020, 0.160, 0.0440), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        // Left & Right outer corner pillars (y in [±0.124, ±0.170])
        queuePart(meshes.bevBox, M.boxAt(parentM, xWall,  0.147,  0.01500, 0.0020, 0.046, 0.0440), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        queuePart(meshes.bevBox, M.boxAt(parentM, xWall, -0.147,  0.01500, 0.0020, 0.046, 0.0440), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        // 2× True Laser-Cut Circular-Hole Fan Wall Tiles (44×44×2.0 mm with Ø38 mm real through-hole at y = ±0.102, z = +0.015!)
        queuePart(meshes.fanWallHole, M.m4Mul(parentM, M.m4Trans(xWall,  0.102, 0.015)), [1,1,1,1], 0.72, 0.34, T_AMB+4, 0, tex.hullBlack, false, 'fanRear');
        queuePart(meshes.fanWallHole, M.m4Mul(parentM, M.m4Trans(xWall, -0.102, 0.015)), [1,1,1,1], 0.72, 0.34, T_AMB+4, 0, tex.hullBlack, false, 'fanRear');
      }

      // Lower Black Powder-Coated 2.0 mm Sheet-Metal Power Bay (Real Bent Steel/Aluminum + M4 Rivets + Interactive Hardware!)
      const pwrOn = P.hw ? P.hw.mainPower : true;
      const estopOn = P.hw ? P.hw.estopPressed : false;
      const chgOn = P.hw ? P.hw.chargerPlugged : false;
      const rearFanSpin = pwrOn && (!P.hw || P.hw.rearFanOn);
      const estopX = estopOn ? -0.258 : -0.266; // Physically depresses 8 mm inward when pressed!
      const swTilt = pwrOn ? 0.24 : -0.24;      // Red KCD4 boat-rocker physically flips ON (I pressed) / OFF (O pressed)!
      addPickable('powerbay', M.m4Pt(chM, [-0.02, 0, -0.005]), 0.17, 0);
      addPickable('estop', M.m4Pt(mHull, [estopX, 0.0, 0.015]), 0.032, 4);
      addPickable('xt60', M.m4Pt(mHull, [-0.268,  0.114, -0.034]), 0.028, 4);
      addPickable('powerSwitch', M.m4Pt(mHull, [-0.268, -0.114, -0.036]), 0.028, 4);
      addPickable('fanRear', M.m4Pt(mHull, [-0.256,  0.102, 0.015]), 0.034, 3);
      addPickable('fanRear', M.m4Pt(mHull, [-0.256, -0.102, 0.015]), 0.034, 3);
      addPickable('breatherValve', M.m4Pt(mHull, [-0.180, -0.173, -0.025]), 0.026, 4);
      function queueBreatherValve(parentM) {
        // Real M12 IP67 Hydrophobic ePTFE (Gore-Tex) Pressure-Equalization Breather Vent Valve flush on right 2.0 mm wall (y = -0.1700)!
        queuePart(meshes.cyl, M.boxAt(parentM, -0.180, -0.1708, -0.025, 0.0185, 0.0185, 0.0016, Math.PI/2, 0, 0), [0.06,0.07,0.09,1], 0.08, 0.80, T_AMB+2, 0, null, false, 'breatherValve');
        queuePart(meshes.hexNut, M.boxAt(parentM, -0.180, -0.1743, -0.025, 0.0155, 0.0155, 0.0055, Math.PI/2, 0, 0), C_STL, 0.96, 0.16, T_AMB+2, 0, null, true, 'breatherValve');
        queuePart(meshes.cyl, M.boxAt(parentM, -0.180, -0.1780, -0.025, 0.0120, 0.0120, 0.0030, Math.PI/2, 0, 0), C_ALU, 0.94, 0.18, T_AMB+2, 0, null, false, 'breatherValve');
        queuePart(meshes.cyl, M.boxAt(parentM, -0.180, -0.1796, -0.025, 0.0085, 0.0085, 0.0010, Math.PI/2, 0, 0), C_WHT, 0.04, 0.88, T_AMB+2, 0.05, null, false, 'breatherValve');
      }
      function queueRearHardware(parentM, xWall) {
        // 1) Centered Industrial Yellow Hazard E-Stop Collar Ring (Ø42mm) + Black Bezel + Depressible Red Mushroom Cap (between Fan L & Fan R!)
        queuePart(meshes.cyl, M.boxAt(parentM, xWall - 0.0018, 0.0, 0.015, 0.042, 0.042, 0.003, 0, Math.PI/2, 0), [0.96,0.78,0.08,1], 0.18, 0.42, T_AMB+2, 0, null, false, 'estop');
        queuePart(meshes.cyl, M.boxAt(parentM, xWall - 0.0040, 0.0, 0.015, 0.031, 0.031, 0.006, 0, Math.PI/2, 0), [0.08,0.09,0.11,1], 0.20, 0.48, T_AMB+2, 0, null, false, 'estop');
        queuePart(meshes.cyl, M.boxAt(parentM, estopX - 0.003, 0.0, 0.015, 0.028, 0.028, 0.016, 0, Math.PI/2, 0), C_RED, 0.12, 0.30, T_AMB+2, estopOn ? 0.55 : 0, null, true, 'estop');

        // 2) Laser-Engraved Anodized Technical Nameplate centered on lower rear strip (cleanly flanked by XT60E-M Left & KCD4 Switch Right!)
        queuePart(meshes.flatBox, M.boxAt(parentM, xWall - 0.0016, 0.0, -0.036, 0.0020, 0.144, 0.032), [1,1,1,1], 0.42, 0.32, T_AMB+3, 0.06, tex.rearPlate, false, 'powerbay');
        for (const [ry, rz] of [[-0.066,-0.024],[0.066,-0.024],[-0.066,-0.048],[0.066,-0.048]]) {
          queuePart(meshes.cyl, M.boxAt(parentM, xWall - 0.0028, ry, rz, 0.0034, 0.0034, 0.002, 0, Math.PI/2, 0), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false, 'powerbay');
        }

        // 3) REAL 1:1 Amass XT60E-M Panel-Mount Charging Connector (Rear Panel Left: y = +0.114, z = -0.034 — keyed D-shroud, 3.5mm gold split-bullet pins, M3 bolts & tethered IP54 rubber dust cap!)
        const xY = 0.114, xZ = -0.034, C_XT = [0.96, 0.76, 0.06, 1];
        // Black EPDM sealing backing gasket flush against steel wall
        queuePart(meshes.flatBox, M.boxAt(parentM, xWall - 0.0010, xY, xZ, 0.0016, 0.0315, 0.0142), [0.05,0.06,0.08,1], 0.06, 0.85, T_AMB+2, 0, null, false, 'xt60');
        // Golden-yellow nylon PA66 mounting flange (29.5×12.2×2.8 mm) + 2× Stainless M3 mounting bolts & washers (exact 22 mm pitch!)
        queuePart(meshes.bevBox, M.boxAt(parentM, xWall - 0.0028, xY, xZ, 0.0028, 0.0295, 0.0122), C_XT, 0.14, 0.36, T_AMB+3, 0, null, true, 'xt60');
        for (const dyM of [-0.0110, 0.0110]) {
          queuePart(meshes.cyl, M.boxAt(parentM, xWall - 0.0044, xY + dyM, xZ, 0.0062, 0.0062, 0.0008, 0, Math.PI/2, 0), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false, 'xt60');
          queuePart(meshes.cyl, M.boxAt(parentM, xWall - 0.0054, xY + dyM, xZ, 0.0046, 0.0046, 0.0018, 0, Math.PI/2, 0), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false, 'xt60');
          queuePart(meshes.cyl, M.boxAt(parentM, xWall - 0.0064, xY + dyM, xZ, 0.0021, 0.0021, 0.0004, 0, Math.PI/2, 0), [0.05,0.06,0.08,1], 0.20, 0.78, T_AMB+2, 0, null, false, 'xt60');
        }
        // Molded polarity markings on yellow flange: Red '+' (left/+Y square side) & Black '-' (right/-Y chamfered side)
        queuePart(meshes.flatBox, M.boxAt(parentM, xWall - 0.0043, xY + 0.0094, xZ + 0.0042, 0.0006, 0.0024, 0.0007), C_RED, 0.12, 0.40, T_AMB+3, 0, null, false, 'xt60');
        queuePart(meshes.flatBox, M.boxAt(parentM, xWall - 0.0043, xY + 0.0094, xZ + 0.0042, 0.0006, 0.0007, 0.0024), C_RED, 0.12, 0.40, T_AMB+3, 0, null, false, 'xt60');
        queuePart(meshes.flatBox, M.boxAt(parentM, xWall - 0.0043, xY - 0.0094, xZ + 0.0042, 0.0006, 0.0024, 0.0007), [0.07,0.08,0.10,1], 0.12, 0.50, T_AMB+3, 0, null, false, 'xt60');
        // Dark deep recess interior backing + REAL hollow keyed D-shaped Amass XT60 yellow shroud!
        queuePart(meshes.flatBox, M.boxAt(parentM, xWall - 0.0042, xY, xZ, 0.0010, 0.0132, 0.0062), [0.16,0.12,0.03,1], 0.12, 0.72, T_AMB+3, 0, null, false, 'xt60');
        queuePart(meshes.xt60Shroud, M.boxAt(parentM, xWall - 0.0038, xY, xZ, 0.0086, 0.0160, 0.0084), C_XT, 0.14, 0.34, T_AMB+3, 0, null, true, 'xt60');
        // 2× Real 3.5 mm Gold-Plated Split-Bullet Brass Male Contacts inside recessed shroud (exact 7.2 mm pitch!)
        for (const pyC of [0.0036, -0.0036]) {
          queuePart(meshes.cyl, M.boxAt(parentM, xWall - 0.0076, xY + pyC, xZ, 0.0035, 0.0035, 0.0072, 0, Math.PI/2, 0), C_BRS, 0.96, 0.14, T_AMB+4, 0, null, false, 'xt60');
          queuePart(meshes.flatBox, M.boxAt(parentM, xWall - 0.0112, xY + pyC, xZ, 0.0005, 0.0028, 0.0006), [0.14,0.10,0.04,1], 0.2, 0.7, T_AMB+4, 0, null, false, 'xt60');
        }
        // Tethered Black Soft-Rubber IP54 Dust-Protection Cap hanging cleanly on flexible rubber loop just below XT60 port!
        queuePart(meshes.wireXt60Cap, parentM, [0.06,0.07,0.09,1], 0.06, 0.82, T_AMB+2, 0, null, false, 'xt60');
        queuePart(meshes.bevBox, M.boxAt(parentM, xWall - 0.0048, xY, xZ - 0.0185, 0.0062, 0.0172, 0.0094, 0, 0.15, 0), [0.07,0.08,0.10,1], 0.06, 0.84, T_AMB+2, 0, null, true, 'xt60');
        queuePart(meshes.flatBox, M.boxAt(parentM, xWall - 0.0055, xY - 0.0102, xZ - 0.0185, 0.0020, 0.0048, 0.0052, 0, 0.15, 0), [0.07,0.08,0.10,1], 0.06, 0.84, T_AMB+2, 0, null, false, 'xt60');
        // When Charging: Real Mated Yellow Amass XT60-F Plug + Black Snap-On Rear Strain-Relief Cover + Red/Black 14 AWG Tails + Charger Cord!
        if (chgOn) {
          queuePart(meshes.bevBox, M.boxAt(parentM, xWall - 0.0188, xY, xZ, 0.0148, 0.0160, 0.0086), C_XT, 0.14, 0.34, T_AMB+5, 0.14, null, true, 'xt60');
          queuePart(meshes.bevBox, M.boxAt(parentM, xWall - 0.0298, xY, xZ, 0.0085, 0.0154, 0.0082), [0.09,0.10,0.12,1], 0.12, 0.52, T_AMB+5, 0, null, true, 'xt60');
          queuePart(meshes.cyl, M.boxAt(parentM, xWall - 0.0352, xY + 0.0034, xZ, 0.0034, 0.0034, 0.0052, 0, Math.PI/2, 0), C_RED, 0.08, 0.44, T_AMB+5, 0, null, false, 'xt60');
          queuePart(meshes.cyl, M.boxAt(parentM, xWall - 0.0352, xY - 0.0034, xZ, 0.0034, 0.0034, 0.0052, 0, Math.PI/2, 0), C_BLK, 0.08, 0.46, T_AMB+5, 0, null, false, 'xt60');
          queuePart(meshes.wireCharger, parentM, [0.10,0.11,0.14,1], 0.08, 0.48, T_AMB+4, 0, null, false, 'xt60');
        }

        // 4) REAL 1:1 KCD4-201N 30A Illuminated Red Main Power Rocker Switch (Rear Panel Right: y = -0.114, z = -0.036 — Recessed Bezel, Anti-Bump Guard Ribs & Concave 'I / O' Boat Rocker!)
        const sY = -0.114, sZ = -0.036;
        const bezCol = [0.09, 0.10, 0.13, 1];
        // Recessed black PA66 outer snap-in frame (24×32 mm) built from 4 real walls + dark deep interior well!
        queuePart(meshes.bevBox,  M.boxAt(parentM, xWall - 0.0020, sY, sZ + 0.0142, 0.0036, 0.0240, 0.0036), bezCol, 0.14, 0.46, T_AMB+3, 0, null, true, 'powerSwitch');
        queuePart(meshes.bevBox,  M.boxAt(parentM, xWall - 0.0020, sY, sZ - 0.0142, 0.0036, 0.0240, 0.0036), bezCol, 0.14, 0.46, T_AMB+3, 0, null, true, 'powerSwitch');
        queuePart(meshes.bevBox,  M.boxAt(parentM, xWall - 0.0020, sY + 0.0102, sZ, 0.0036, 0.0036, 0.0256), bezCol, 0.14, 0.46, T_AMB+3, 0, null, true, 'powerSwitch');
        queuePart(meshes.bevBox,  M.boxAt(parentM, xWall - 0.0020, sY - 0.0102, sZ, 0.0036, 0.0036, 0.0256), bezCol, 0.14, 0.46, T_AMB+3, 0, null, true, 'powerSwitch');
        queuePart(meshes.flatBox, M.boxAt(parentM, xWall - 0.0012, sY, sZ, 0.0012, 0.0172, 0.0248), [0.03,0.03,0.04,1], 0.10, 0.88, T_AMB+3, 0, null, false, 'powerSwitch');
        // Raised protective side anti-bump guard ribs (prevents accidental shutoff against clinic doorframes!)
        for (const sideG of [-0.0110, 0.0110]) {
          queuePart(meshes.bevBox, M.boxAt(parentM, xWall - 0.0052, sY + sideG, sZ, 0.0046, 0.0022, 0.0295), [0.11,0.12,0.16,1], 0.16, 0.44, T_AMB+3, 0, null, true, 'powerSwitch');
        }
        // Real Sculpted Concave Translucent-Red Boat Rocker Paddle pivoting smoothly between ON ('I' pressed) & OFF ('O' pressed)!
        const swM = M.m4Mul(M.m4Mul(parentM, M.m4Trans(xWall - 0.0034, sY, sZ)), M.m4RotY(swTilt));
        const rCol = pwrOn ? [0.95, 0.14, 0.12, 1] : [0.36, 0.06, 0.07, 1];
        const rCore = pwrOn ? [1.0, 0.24, 0.16, 1] : [0.30, 0.05, 0.06, 1];
        const rEm  = pwrOn ? 0.62 : 0.0;
        // Central pivot saddle + upper concave boat wing ('I') + lower concave boat wing ('O')
        queuePart(meshes.bevBox, M.boxAt(swM, -0.0020, 0,  0.0000, 0.0056, 0.0156, 0.0095), rCore, 0.10, 0.24, T_AMB+4, rEm * 1.15, null, true, 'powerSwitch');
        queuePart(meshes.bevBox, M.boxAt(swM, -0.0038, 0,  0.0066, 0.0046, 0.0156, 0.0102, 0, -0.24, 0), rCol, 0.12, 0.22, T_AMB+4, rEm, null, true, 'powerSwitch');
        queuePart(meshes.bevBox, M.boxAt(swM, -0.0038, 0, -0.0066, 0.0046, 0.0156, 0.0102, 0,  0.24, 0), rCol, 0.12, 0.22, T_AMB+4, rEm * 0.85, null, true, 'powerSwitch');
        // Crisp embossed white 'I' (ON) bar on upper wing & 'O' (OFF) ring on lower wing!
        queuePart(meshes.flatBox, M.boxAt(swM, -0.0063, 0,  0.0072, 0.0008, 0.0014, 0.0050, 0, -0.24, 0), C_WHT, 0.08, 0.35, null, pwrOn ? 0.85 : 0.08, null, false, 'powerSwitch');
        queuePart(meshes.cyl,     M.boxAt(swM, -0.0062, 0, -0.0072, 0.0048, 0.0048, 0.0008, 0, Math.PI/2 + 0.24, 0), C_WHT, 0.08, 0.35, null, pwrOn ? 0.65 : 0.08, null, false, 'powerSwitch');
        queuePart(meshes.cyl,     M.boxAt(swM, -0.0065, 0, -0.0072, 0.0028, 0.0028, 0.0006, 0, Math.PI/2 + 0.24, 0), rCol,  0.12, 0.24, null, rEm * 0.85, null, false, 'powerSwitch');

        // 5) 6× Real 3D Stainless M4 DIN 912 Socket-Head Rear Panel Bolts + DIN 125 Washers flush on 2.0 mm rear wall (xWall = -0.2600)!
        for (const [by, bz] of [[-0.156,0.047],[0.0,0.047],[0.156,0.047],[-0.156,-0.053],[0.0,-0.054],[0.156,-0.053]]) {
          queuePart(meshes.cyl, M.boxAt(parentM, xWall - 0.0004,  by, bz, 0.0090, 0.0090, 0.0008, 0, Math.PI/2, 0), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false, 'powerbay');
          queuePart(meshes.cyl, M.boxAt(parentM, xWall - 0.00255, by, bz, 0.0070, 0.0070, 0.0035, 0, Math.PI/2, 0), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false, 'powerbay');
          queuePart(meshes.cyl, M.boxAt(parentM, xWall - 0.00435, by, bz, 0.0031, 0.0031, 0.0005, 0, Math.PI/2, 0), [0.05,0.06,0.08,1], 0.20, 0.78, T_AMB+2, 0, null, false, 'powerbay');
        }
      }
      function queueFrontDiffFlange(parentM, xWall, withInnerNut) {
        // CNC Brushed Aluminum 3.0 mm Central Differential Bearing Flange Plate (54×54×3.0 mm) flush on 2.0 mm front wall (xWall = +0.2200)!
        queuePart(meshes.bevBox, M.boxAt(parentM, xWall + 0.0015, 0.0, 0.010, 0.0030, 0.054, 0.054), C_ALU, 0.90, 0.22, T_AMB+2, 0, null, true, 'suspension');
        // Flanged bearing housing boss (Ø32 mm) + dark oil-seal bushing (Ø22 mm) receiving the differential pivot shaft
        queuePart(meshes.cyl, M.boxAt(parentM, xWall + 0.0065, 0.0, 0.010, 0.032, 0.032, 0.0070, 0, Math.PI/2, 0), [0.36,0.40,0.46,1], 0.82, 0.26, T_AMB+2, 0, null, true, 'suspension');
        queuePart(meshes.cyl, M.boxAt(parentM, xWall + 0.0104, 0.0, 0.010, 0.022, 0.022, 0.0012, 0, Math.PI/2, 0), [0.08,0.09,0.11,1], 0.15, 0.65, T_AMB+2, 0, null, false, 'suspension');
        // 4× Real Stainless M4 DIN 912 Socket Bolts + DIN 125 Washers (+ inner DIN 985 Nyloc Nuts & M4 Threads in Cutaway!)
        for (const [fy, fz] of [[-0.020, 0.030],[0.020, 0.030],[-0.020, -0.010],[0.020, -0.010]]) {
          queuePart(meshes.cyl, M.boxAt(parentM, xWall + 0.0034,  fy, fz, 0.0090, 0.0090, 0.0008, 0, Math.PI/2, 0), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false, 'suspension');
          queuePart(meshes.cyl, M.boxAt(parentM, xWall + 0.00555, fy, fz, 0.0070, 0.0070, 0.0035, 0, Math.PI/2, 0), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false, 'suspension');
          queuePart(meshes.cyl, M.boxAt(parentM, xWall + 0.00735, fy, fz, 0.0031, 0.0031, 0.0005, 0, Math.PI/2, 0), [0.05,0.06,0.08,1], 0.20, 0.78, T_AMB+2, 0, null, false, 'suspension');
          if (withInnerNut) {
            queuePart(meshes.cyl,    M.boxAt(parentM, xWall - 0.0024, fy, fz, 0.0090, 0.0090, 0.0008, 0, Math.PI/2, 0), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false, 'suspension');
            queuePart(meshes.hexNut, M.boxAt(parentM, xWall - 0.0047, fy, fz, 0.0070, 0.0070, 0.0038, 0, Math.PI/2, 0), C_STL, 0.95, 0.15, T_AMB+2, 0, null, false, 'suspension');
            queuePart(meshes.cyl,    M.boxAt(parentM, xWall - 0.0071, fy, fz, 0.0056, 0.0056, 0.0010, 0, Math.PI/2, 0), [0.12,0.44,0.88,1], 0.12, 0.45, T_AMB+2, 0, null, false, 'suspension');
            queuePart(meshes.cyl,    M.boxAt(parentM, xWall - 0.0052, fy, fz, 0.0040, 0.0040, 0.0080, 0, Math.PI/2, 0), C_STL, 0.92, 0.20, T_AMB+2, 0, tex.threadM8, false, 'suspension');
          }
        }
      }
      function queueFrontBulkheadGlands(parentM, xWall, withInnerNut) {
        // 2× Real IP67 PG7 Black Nylon Waterproof Cable Glands flush on 2.0 mm front wall (xWall = +0.2200)!
        for (const s of [1, -1]) {
          const gy = s * 0.128, gz = 0.044;
          // EPDM sealing O-ring flush against outer face of 2.0 mm wall
          queuePart(meshes.cyl,    M.boxAt(parentM, xWall + 0.0008, gy, gz, 0.0145, 0.0145, 0.0016, 0, Math.PI/2, 0), [0.05,0.06,0.08,1], 0.06, 0.85, T_AMB+2, 0, null, false, 'cliffSensor');
          // PG7 hex flange body + threaded neck + dome compression sealing nut + rubber strain-relief boot
          queuePart(meshes.hexNut, M.boxAt(parentM, xWall + 0.0035, gy, gz, 0.0130, 0.0130, 0.0038, 0, Math.PI/2, 0), [0.11,0.12,0.15,1], 0.14, 0.50, T_AMB+2, 0, null, true,  'cliffSensor');
          queuePart(meshes.cyl,    M.boxAt(parentM, xWall + 0.0068, gy, gz, 0.0098, 0.0098, 0.0028, 0, Math.PI/2, 0), [0.22,0.24,0.28,1], 0.18, 0.48, T_AMB+2, 0, tex.threadM8, false, 'cliffSensor');
          queuePart(meshes.hexNut, M.boxAt(parentM, xWall + 0.0096, gy, gz, 0.0112, 0.0112, 0.0036, 0, Math.PI/2, 0), [0.11,0.12,0.15,1], 0.14, 0.48, T_AMB+2, 0, null, true,  'cliffSensor');
          queuePart(meshes.cyl,    M.boxAt(parentM, xWall + 0.0130, gy, gz, 0.0072, 0.0072, 0.0042, 0, Math.PI/2, 0), [0.07,0.08,0.10,1], 0.08, 0.72, T_AMB+2, 0, null, false, 'cliffSensor');
          if (withInnerNut) {
            queuePart(meshes.cyl,    M.boxAt(parentM, xWall - 0.0052, gy, gz, 0.0102, 0.0102, 0.0064, 0, Math.PI/2, 0), [0.24,0.26,0.30,1], 0.18, 0.46, T_AMB+3, 0, tex.threadM8, false, 'cliffSensor');
            queuePart(meshes.hexNut, M.boxAt(parentM, xWall - 0.0035, gy, gz, 0.0132, 0.0132, 0.0030, 0, Math.PI/2, 0), C_BRS, 0.90, 0.24, T_AMB+3, 0, null, false, 'cliffSensor');
          }
        }
      }
      function queueSideIntakeVent(parentM, s) {
        // Framed Side PVC Dust-Filter Intake Grille (84×46 mm) flush on 2.0 mm side wall outer face (|y| = 0.1700)!
        const yFace = s * 0.1700;
        const heatT = (s > 0 ? sim.temp.btsL : sim.temp.btsR) * 0.68;
        // 4-sided 2.0 mm anodized dark-steel outer mounting bezel frame (|y| in [0.1700, 0.1720])
        queuePart(meshes.bevBox, M.boxAt(parentM, 0.148, yFace + s * 0.0010,  0.0280, 0.084, 0.0020, 0.006), [0.10,0.12,0.15,1], 0.68, 0.34, heatT, 0, null, false, 'powerbay');
        queuePart(meshes.bevBox, M.boxAt(parentM, 0.148, yFace + s * 0.0010, -0.0120, 0.084, 0.0020, 0.006), [0.10,0.12,0.15,1], 0.68, 0.34, heatT, 0, null, false, 'powerbay');
        queuePart(meshes.bevBox, M.boxAt(parentM, 0.109, yFace + s * 0.0010,  0.0080, 0.006, 0.0020, 0.036), [0.10,0.12,0.15,1], 0.68, 0.34, heatT, 0, null, false, 'powerbay');
        queuePart(meshes.bevBox, M.boxAt(parentM, 0.187, yFace + s * 0.0010,  0.0080, 0.006, 0.0020, 0.036), [0.10,0.12,0.15,1], 0.68, 0.34, heatT, 0, null, false, 'powerbay');
        // Fine black PVC dust-filter mesh seated flush inside the open bezel (72×34 mm) — visually cakes with dust as lab.dust.clogPct rises!
        const dClog = (P.lab && P.lab.dust) ? (P.lab.dust.clogPct / 100.0) : 0;
        const mTint = [1.0 + dClog * 0.35, 1.0 + dClog * 0.22, 1.0 + dClog * 0.06, 1];
        queuePart(meshes.flatBox, M.boxAt(parentM, 0.148, yFace + s * 0.0005, 0.008, 0.072, 0.0008, 0.034), mTint, 0.14, 0.70 + dClog * 0.24, heatT, 0, tex.ventMesh, false, 'powerbay');
        if (dClog > 0.25 && !thermal) {
          // Visible dusty lint buildup mat clogging the side filter pores!
          queuePart(meshes.flatBox, M.boxAt(parentM, 0.148, yFace + s * 0.0011, 0.008, 0.068 * dClog, 0.0006, 0.031 * dClog), [0.48,0.44,0.38,1], 0.04, 0.94, heatT, 0, null, false, 'powerbay');
        }
        // Angled 2.0 mm IP54 top rain-deflector drip hood
        queuePart(meshes.bevBox, M.boxAt(parentM, 0.148, yFace + s * 0.0044, 0.0318, 0.086, 0.0088, 0.0020, s * 0.32, 0, 0), [0.13,0.15,0.18,1], 0.74, 0.30, T_AMB+2, 0, null, true, 'powerbay');
        // 4× Real Stainless M3 DIN 912 Socket-Head Cap Screws + DIN 125 Washers + Dark Hex Sockets flush on bezel outer face (|y| = 0.1720)!
        for (const [vx, vz] of [[0.109, 0.0280],[0.187, 0.0280],[0.109, -0.0120],[0.187, -0.0120]]) {
          queuePart(meshes.cyl, M.boxAt(parentM, vx, yFace + s * 0.00225, vz, 0.0070, 0.0070, 0.0005, Math.PI/2, 0, 0), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false, 'powerbay');
          queuePart(meshes.cyl, M.boxAt(parentM, vx, yFace + s * 0.00390, vz, 0.0055, 0.0055, 0.0028, Math.PI/2, 0, 0), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false, 'powerbay');
          queuePart(meshes.cyl, M.boxAt(parentM, vx, yFace + s * 0.00535, vz, 0.0025, 0.0025, 0.0005, Math.PI/2, 0, 0), [0.05,0.06,0.08,1], 0.20, 0.78, T_AMB+2, 0, null, false, 'powerbay');
        }
      }
      function queuePunchedFrontSideCheek(parentM, s) {
        // Real 2.0 mm sheet-metal front-side panel (x in [+0.098, +0.220], |y| in [0.1680, 0.1700]) WITH REAL PUNCHED 72×34 mm CUTOUT!
        const sy = s * 0.1690;
        // Bottom strip below intake hole (z in [-0.0635, -0.0090])
        queuePart(meshes.bevBox, M.boxAt(parentM, 0.159, sy, -0.03625, 0.122, 0.0020, 0.0545), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        // Top strip above intake hole (z in [+0.0250, +0.0585])
        queuePart(meshes.bevBox, M.boxAt(parentM, 0.159, sy,  0.04175, 0.122, 0.0020, 0.0335), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        // Front vertical frame post (x in [+0.184, +0.220], z in [-0.0090, +0.0250])
        queuePart(meshes.bevBox, M.boxAt(parentM, 0.202, sy,  0.00800, 0.036, 0.0020, 0.0340), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        // Rear vertical frame post (x in [+0.098, +0.112], z in [-0.0090, +0.0250])
        queuePart(meshes.bevBox, M.boxAt(parentM, 0.105, sy,  0.00800, 0.014, 0.0020, 0.0340), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        queueSideIntakeVent(parentM, s);
      }
      if (!showInt) {
        // Real 6-Plate Bent Sheet-Metal Power Bay Enclosure (3.0 mm Base Floor + 2.0 mm Walls with Punched Rear Fan Holes & Side Intakes!)
        queuePart(meshes.bevBox, M.boxAt(mHull, -0.020, 0, -0.0620, 0.480, 0.340, 0.0030), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        queuePart(meshes.bevBox, M.boxAt(mHull, -0.020, 0,  0.0575, 0.480, 0.340, 0.0020), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        // Recessed dark interior light-trap bulkhead behind fans (x = -0.226)
        queuePart(meshes.flatBox, M.boxAt(mHull, -0.226, 0, -0.0025, 0.0020, 0.320, 0.114), [0.04,0.05,0.07,1], 0.18, 0.85, T_AMB+6, 0, null, false, 'powerbay');
        // Solid IP54 2.0 mm Front Wall (x in [0.2180, 0.2200]) + 3.0 mm Bolted Differential Bearing Flange + Twin IP67 PG7 Cable Glands!
        queuePart(meshes.bevBox, M.boxAt(mHull,  0.2190, 0, -0.0025, 0.0020, 0.340, 0.1220), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        queueFrontDiffFlange(mHull, 0.2200, false);
        queueFrontBulkheadGlands(mHull, 0.2200, false);
        // Full 2.0 mm Left & Right Side Panels (|y| in [0.1680, 0.1700])
        for (const side of [1, -1]) {
          const sy = side * 0.1690;
          queuePart(meshes.bevBox, M.boxAt(mHull, -0.081, sy, -0.0025, 0.358, 0.0020, 0.1220), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
          queuePunchedFrontSideCheek(mHull, side);
          // True-Scale Stainless M3 DIN 912 Side-Panel Service Bolts flush on |y| = 0.1700!
          for (const bxS of [-0.242, -0.035, 0.090, 0.206]) {
            for (const bzS of [-0.050, 0.047]) {
              queuePart(meshes.cyl, M.boxAt(mHull, bxS, side * 0.17025, bzS, 0.0070, 0.0070, 0.0005, Math.PI/2, 0, 0), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false, 'powerbay');
              queuePart(meshes.cyl, M.boxAt(mHull, bxS, side * 0.17190, bzS, 0.0055, 0.0055, 0.0028, Math.PI/2, 0, 0), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false, 'powerbay');
              queuePart(meshes.cyl, M.boxAt(mHull, bxS, side * 0.17335, bzS, 0.0025, 0.0025, 0.0005, Math.PI/2, 0, 0), [0.05,0.06,0.08,1], 0.20, 0.78, T_AMB+2, 0, null, false, 'powerbay');
            }
          }
          for (const gx of [0.060, -0.135]) {
            queuePart(meshes.cyl, M.boxAt(mHull, gx, side*0.1715, -0.018, 0.014, 0.014, 0.007, Math.PI/2, 0, 0), [0.10,0.12,0.15,1], 0.10, 0.72, T_AMB+3, 0, null, false, 'powerbay');
          }
        }
        queueBreatherValve(mHull);
        // CNC-Punched 2.0 mm Rear Wall (x in [-0.2600, -0.2580]) + Dual Internal 4010 Fans + Chrome Guards + Rear Hardware flush at -0.2600!
        queuePunchedRearWall(mHull, -0.2590);
        queueRearFan4010(mHull, -0.2530,  0.102, 0.015, sim.bayFanAngleL, sim.bayFanRpmL);
        queueRearFan4010(mHull, -0.2530, -0.102, 0.015, sim.bayFanAngleR, sim.bayFanRpmR);
        queueRearHardware(mHull, -0.2600);
        // Continuous Black EPDM Splash-Seal Gasket Cord along top rim (z = 0.0595)
        for (const sy of [0.169, -0.169]) queuePart(meshes.flatBox, M.boxAt(mHull, -0.02, sy, 0.0595, 0.48, 0.0036, 0.0022), [0.05,0.06,0.08,1], 0.04, 0.88, T_AMB+2, 0, null, false, 'powerbay');
      } else {
        // In exploded mode, drop the 2.0 mm bent sheet-metal lower hull shell cleanly below the electronics!
        if (exp > 0.12) {
          queuePart(meshes.bevBox, M.boxAt(mHull, -0.02, 0, -0.048, 0.48, 0.34, 0.022), [1,1,1,1], 0.72, 0.36, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
        }
        // ========== 1:1 MILLIMETER-EXACT SHEET-METAL POWER BAY INTERIOR (480 × 340 × 122 mm, 3.0 mm Base + 2.0 mm Framed Cutaway Walls!) ==========
        // Real 3.0 mm structural brushed aluminum base plate (z in [-0.0635, -0.0605]) + 2.0 mm internal corner L-brackets
        queuePart(meshes.bevBox, M.boxAt(chM, -0.02, 0, -0.0620, 0.48, 0.34, 0.0030), [0.22,0.25,0.30,1], 0.84, 0.28, T_AMB+3, 0, null, true, 'powerbay');
        for (const [px, py] of [[-0.248,0.160],[-0.248,-0.160],[0.208,0.160],[0.208,-0.160]]) {
          queuePart(meshes.flatBox, M.boxAt(chM, px, py, -0.0025, 0.012, 0.0020, 0.116), C_ALU, 0.88, 0.24, T_AMB+2, 0, null, false, 'powerbay');
          queuePart(meshes.flatBox, M.boxAt(chM, px, py, -0.0025, 0.0020, 0.012, 0.116), C_ALU, 0.88, 0.24, T_AMB+2, 0, null, false, 'powerbay');
        }
        // In Cutaway (Разрез) mode, keep REAL 2.0 mm powder-coated Front/Rear walls & Side Panels with Intakes!
        if (exp <= 0.12) {
          queuePart(meshes.bevBox, M.boxAt(chM,  0.2190, 0, -0.0025, 0.0020, 0.340, 0.1220), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
          queueFrontDiffFlange(chM, 0.2200, true);
          queueFrontBulkheadGlands(chM, 0.2200, true);
          queuePunchedRearWall(chM, -0.2590);
          queueRearHardware(chM, -0.2600);
          // Black EPDM rubber splash-seal gasket cord around upper perimeter of black hull
          for (const sy of [0.169, -0.169]) queuePart(meshes.flatBox, M.boxAt(chM, -0.02, sy, 0.0595, 0.48, 0.0036, 0.0022), [0.05,0.06,0.08,1], 0.04, 0.88, T_AMB+2, 0, null, false, 'powerbay');
          // Left & Right 2.0 mm side walls: SOLID Front Side Intake Panels + Framed CAD Inspection Window!
          for (const s of [1, -1]) {
            const sy = s * 0.1690;
            queuePunchedFrontSideCheek(chM, s);
            // Continuous 24 mm lower sill + 16 mm upper mounting rail across inspection window (x in [-0.214, +0.098])
            queuePart(meshes.bevBox, M.boxAt(chM, -0.058, sy, -0.0515, 0.312, 0.0020, 0.024), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
            queuePart(meshes.bevBox, M.boxAt(chM, -0.058, sy,  0.0505, 0.312, 0.0020, 0.016), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
            // Machined bright cut-edge highlight along inspection window sills (shows exact 2.0 mm wall thickness!)
            queuePart(meshes.flatBox, M.boxAt(chM, -0.058, sy, -0.0390, 0.312, 0.0021, 0.0014), C_ALU, 0.92, 0.20, T_AMB+3, 0, null, false, 'powerbay');
            queuePart(meshes.flatBox, M.boxAt(chM, -0.058, sy,  0.0420, 0.312, 0.0021, 0.0014), C_ALU, 0.92, 0.20, T_AMB+3, 0, null, false, 'powerbay');
            // Rear solid cheek pillar
            queuePart(meshes.bevBox, M.boxAt(chM, -0.237, sy, -0.0025, 0.046, 0.0020, 0.1220), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
            // 2× Structural M8-rod load-bearing side wall ribs + rubber motor-wire grommets
            for (const rx of [0.060, -0.135]) {
              queuePart(meshes.bevBox, M.boxAt(chM, rx, sy, -0.0025, 0.032, 0.0020, 0.1220), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, true, 'powerbay');
              queuePart(meshes.cyl, M.boxAt(chM, rx, s * 0.1705, -0.018, 0.014, 0.014, 0.007, Math.PI/2, 0, 0), [0.10,0.12,0.15,1], 0.10, 0.72, T_AMB+3, 0, null, false, 'powerbay');
            }
          }
          // Right 2.0 mm mounting boss ear holding M12 IP67 ePTFE Breather Valve + inner M12 thread & brass locknut flush at y = -0.1680!
          queuePart(meshes.bevBox, M.boxAt(chM, -0.180, -0.1690, -0.028, 0.026, 0.0020, 0.036), [1,1,1,1], 0.72, 0.34, T_AMB+3, 0, tex.hullBlack, false, 'breatherValve');
          queueBreatherValve(chM);
          queuePart(meshes.cyl,    M.boxAt(chM, -0.180, -0.1645, -0.025, 0.0120, 0.0120, 0.0070, Math.PI/2, 0, 0), C_STL, 0.90, 0.22, T_AMB+2, 0, tex.threadM8, false, 'breatherValve');
          queuePart(meshes.hexNut, M.boxAt(chM, -0.180, -0.1660, -0.025, 0.0160, 0.0160, 0.0040, Math.PI/2, 0, 0), C_BRS, 0.92, 0.20, T_AMB+2, 0, null, false, 'breatherValve');
        } else {
          // Exploded view: keep slim 2.0 mm perimeter stiffening lip on the tray so internals stay 100% open
          for (const sy of [0.1685, -0.1685]) {
            queuePart(meshes.flatBox, M.boxAt(chM, -0.02, sy, -0.0525, 0.48, 0.0020, 0.016), [0.18,0.20,0.24,1], 0.82, 0.30, T_AMB+3, 0, null, false, 'powerbay');
          }
          if (chgOn) {
            queuePart(meshes.wireCharger, chM, [0.10,0.11,0.14,1], 0.08, 0.48, T_AMB+4, 0, null, false, 'xt60');
          }
        }

        // 1. REAL 1:1 12.8V 12Ah LiFePO4 4S BATTERY PACK (151 × 98 × 84 mm) — INDIVIDUALLY CLICKABLE 'battery'!
        const batX = -0.038;
        addPickable('battery', M.m4Pt(chM, [batX, 0, -0.010]), 0.084, 2);
        // Rubber anti-vibration tray pad under battery
        queuePart(meshes.flatBox, M.boxAt(chM, batX, 0, -0.056, 0.160, 0.108, 0.005), [0.05,0.06,0.07,1], 0.05, 0.90, T_AMB+2, 0, null, false, 'battery');
        // Main blue LiFePO4 cell block (151×98×78 mm) + crisp printed spec label
        queuePart(meshes.bevBox, M.boxAt(chM, batX, 0, -0.014, 0.151, 0.098, 0.078), [1,1,1,1], 0.14, 0.36, sim.temp.battery, 0, tex.lifepo4, true, 'battery');
        // Top black protective BMS cover plate (151×98×7 mm)
        queuePart(meshes.bevBox, M.boxAt(chM, batX, 0,  0.028, 0.152, 0.099, 0.007), [0.08,0.09,0.11,1], 0.18, 0.45, sim.temp.battery, 0, null, true, 'battery');
        // Dual M5 brass battery terminals + crimped copper M5 ring lugs + Red (+12V) & Black (GND) silicone boots
        queuePart(meshes.cyl, M.boxAt(chM, batX + 0.042,  0.032, 0.036, 0.014, 0.014, 0.014), C_BRS, 0.92, 0.20, sim.temp.battery+2, 0, null, true, 'battery');
        queuePart(meshes.flatBox, M.boxAt(chM, batX + 0.052,  0.032, 0.039, 0.016, 0.009, 0.0022), C_BRS, 0.94, 0.18, sim.temp.battery+2, 0, null, false, 'battery');
        queuePart(meshes.bevBox, M.boxAt(chM, batX + 0.042,  0.032, 0.041, 0.018, 0.018, 0.008), C_RED, 0.10, 0.40, sim.temp.battery+2, 0, null, false, 'battery');
        queuePart(meshes.cyl, M.boxAt(chM, batX + 0.042, -0.032, 0.036, 0.014, 0.014, 0.014), C_BRS, 0.92, 0.20, sim.temp.battery+2, 0, null, true, 'battery');
        queuePart(meshes.flatBox, M.boxAt(chM, batX + 0.052, -0.032, 0.039, 0.016, 0.009, 0.0022), C_BRS, 0.94, 0.18, sim.temp.battery+2, 0, null, false, 'battery');
        queuePart(meshes.bevBox, M.boxAt(chM, batX + 0.042, -0.032, 0.041, 0.018, 0.018, 0.008), C_BLK, 0.10, 0.40, sim.temp.battery+2, 0, null, false, 'battery');
        // Dual heavy-duty black nylon retention straps + aluminum tension buckles + 2x Aluminum End-Stop L-Brackets (3.3G shock retention!)
        for (const sx of [batX - 0.042, batX + 0.012]) {
          queuePart(meshes.bevBox, M.boxAt(chM, sx, 0, -0.012, 0.018, 0.104, 0.090), [0.06,0.07,0.08,1], 0.06, 0.85, T_AMB+2, 0, null, true, 'battery');
          queuePart(meshes.bevBox, M.boxAt(chM, sx, 0,  0.035, 0.022, 0.024, 0.006), C_ALU, 0.88, 0.24, T_AMB+2, 0, null, false, 'battery');
        }
        for (const [ex, fDir] of [[batX - 0.078, -1], [batX + 0.078, 1]]) {
          queuePart(meshes.bevBox, M.boxAt(chM, ex, 0, -0.050, 0.0032, 0.088, 0.020), C_ALU, 0.90, 0.22, T_AMB+2, 0, null, false, 'battery');
          queuePart(meshes.flatBox, M.boxAt(chM, ex + fDir*0.006, 0, -0.059, 0.014, 0.088, 0.0028), C_ALU, 0.90, 0.22, T_AMB+2, 0, null, false, 'battery');
          for (const byS of [-0.030, 0.030]) {
            queuePart(meshes.hexNut, M.boxAt(chM, ex + fDir*0.007, byS, -0.0565, 0.006, 0.006, 0.003), C_STL, 0.95, 0.16, T_AMB+2, 0, null, false, 'battery');
          }
        }
        // Green 4S 40A LiFePO4 BMS PCB (56×45 mm) + 8× TO-252 MOSFETs + White JST-XH 5-Pin Balance Header on top of battery!
        queuePart(meshes.flatBox, M.boxAt(chM, batX - 0.028, 0, 0.0332, 0.056, 0.045, 0.0026), [1,1,1,1], 0.20, 0.40, sim.temp.battery+3, 0, tex.bms4s, true, 'battery');
        for (let mi = 0; mi < 4; mi++) {
          for (const myM of [-0.011, 0.008]) {
            queuePart(meshes.bevBox, M.boxAt(chM, batX - 0.045 + mi * 0.0105, myM, 0.0355, 0.0065, 0.0060, 0.0024), C_BLK, 0.16, 0.44, sim.temp.battery+4, 0, null, false, 'battery');
          }
        }
        queuePart(meshes.bevBox, M.boxAt(chM, batX + 0.003, 0.008, 0.0365, 0.007, 0.014, 0.0065), C_WHT, 0.08, 0.36, sim.temp.battery+2, 0, null, false, 'battery');
        // Miniature rubber cell-tap grommet on top of BMS battery lid where balance harness enters cleanly!
        queuePart(meshes.cyl, M.boxAt(chM, -0.012, 0.008, 0.0318, 0.0075, 0.0075, 0.0028), [0.06,0.07,0.09,1], 0.08, 0.78, sim.temp.battery+2, 0, null, false, 'battery');
        queuePart(meshes.wireBmsBal, chM, [0.92,0.94,0.98,1], 0.06, 0.48, sim.temp.battery+2, 0, null, false, 'battery');

        // 2× TB-1504 Black 4-Position Barrier Screw Terminal Strips (54×22×17 mm bolted to aluminum floor with M3 screws & crimp fork lugs!)
        for (const s of [1, -1]) {
          const ty = s * 0.132;
          addPickable('terminals', M.m4Pt(chM, [-0.035, ty, -0.048]), 0.032, 2);
          queuePart(meshes.bevBox, M.boxAt(chM, -0.035, ty, -0.0545, 0.064, 0.022, 0.0085), [0.08,0.09,0.11,1], 0.12, 0.48, T_AMB+6, 0, null, true, 'terminals');
          // 2× M3 stainless mounting bolts on TB-1504 end mounting ears
          for (const exTb of [-0.063, -0.007]) {
            queuePart(meshes.cyl, M.boxAt(chM, exTb, ty, -0.0495, 0.0052, 0.0052, 0.0022), C_STL, 0.96, 0.14, T_AMB+4, 0, null, false, 'terminals');
          }
          for (let bi = 0; bi < 5; bi++) {
            queuePart(meshes.flatBox, M.boxAt(chM, -0.059 + bi * 0.012, ty, -0.0465, 0.0022, 0.021, 0.011), [0.07,0.08,0.10,1], 0.12, 0.50, T_AMB+6, 0, null, false, 'terminals');
          }
          for (let ti = 0; ti < 4; ti++) {
            queuePart(meshes.flatBox, M.boxAt(chM, -0.053 + ti * 0.012, ty, -0.0488, 0.0085, 0.010, 0.0020), C_STL, 0.92, 0.22, T_AMB+6, 0, null, false, 'terminals');
            queuePart(meshes.cyl, M.boxAt(chM, -0.053 + ti * 0.012, ty, -0.0465, 0.0055, 0.0055, 0.003), C_STL, 0.95, 0.16, T_AMB+6, 0, null, false, 'terminals');
            // Crimp fork spade terminal tab clamped under screw
            queuePart(meshes.flatBox, M.boxAt(chM, -0.053 + ti * 0.012, ty + s * 0.009, -0.0484, 0.0048, 0.0065, 0.0012), C_BRS, 0.94, 0.18, T_AMB+6, 0, null, false, 'terminals');
          }
        }
        // Live 0.28" 3-Digit Red LED Mini-Voltmeter inside cutaway bay — CLICKABLE 'voltmeter'!
        addPickable('voltmeter', M.m4Pt(chM, [-0.092, 0.157, -0.043]), 0.026, 3);
        queuePart(meshes.bevBox, M.boxAt(chM, -0.092, 0.157, -0.043, 0.032, 0.008, 0.015), C_BLK, 0.14, 0.42, T_AMB+4, 0, null, false, 'voltmeter');
        queuePart(meshes.flatBox, M.boxAt(chM, -0.092, 0.1618, -0.043, 0.028, 0.0015, 0.012), [1,1,1,1], 0.06, 0.18, null, pwrOn ? 0.92 : 0.0, tex.voltLed, false, 'voltmeter');

        // 2. POWER DISTRIBUTION ZONE (x = +0.078): +12V & GND Brass Busbars ('terminals') with M3 Floor Bolts & Copper Ring Lugs + 30A Fuse ('fuse30a')!
        for (const [by, bCol] of [[0.105, C_RED], [-0.105, C_BLK]]) {
          addPickable('terminals', M.m4Pt(chM, [0.078, by, -0.046]), 0.028, 2);
          queuePart(meshes.bevBox, M.boxAt(chM, 0.078, by, -0.0525, 0.018, 0.060, 0.012), bCol, 0.15, 0.45, T_AMB+5, 0, null, true, 'terminals');
          for (const oyM of [-0.026, 0.026]) {
            queuePart(meshes.cyl, M.boxAt(chM, 0.078, by + oyM, -0.0462, 0.0046, 0.0046, 0.0018), C_STL, 0.96, 0.14, T_AMB+4, 0, null, false, 'terminals');
          }
          queuePart(meshes.flatBox, M.boxAt(chM, 0.078, by, -0.045, 0.010, 0.046, 0.003), C_BRS, 0.94, 0.18, T_AMB+6, 0, null, false, 'terminals');
          for (let si = 0; si < 4; si++) {
            const syN = by - 0.018 + si * 0.012;
            queuePart(meshes.cyl,    M.boxAt(chM, 0.078, syN, -0.0432, 0.0092, 0.0092, 0.0012), [0.85,0.52,0.22,1], 0.94, 0.18, T_AMB+6, 0, null, false, 'terminals');
            queuePart(meshes.hexNut, M.boxAt(chM, 0.078, syN, -0.0405, 0.0070, 0.0070, 0.0052), C_STL, 0.94, 0.16, T_AMB+6, 0, null, false, 'terminals');
          }
        }
        // 30A Fuse Holder + Brass Entry Terminals + Translucent Green 30A Fuse + visible internal metal fusible link (disappears if BLOWN!) — CLICKABLE 'fuse30a'!
        addPickable('fuse30a', M.m4Pt(chM, [0.076, 0.028, -0.040]), 0.028, 3);
        queuePart(meshes.bevBox, M.boxAt(chM, 0.076, 0.028, -0.0485, 0.018, 0.034, 0.020), [0.10,0.11,0.13,1], 0.12, 0.48, T_AMB+7, 0, null, true, 'fuse30a');
        for (const fyT of [0.014, 0.042]) {
          queuePart(meshes.bevBox, M.boxAt(chM, 0.076, fyT, -0.043, 0.0085, 0.006, 0.0055), C_BRS, 0.94, 0.18, T_AMB+7, 0, null, false, 'fuse30a');
        }
        const fuseCol = P.faults.fuseBlown ? [0.22,0.17,0.17,1] : [0.14,0.82,0.36,1];
        queuePart(meshes.bevBox, M.boxAt(chM, 0.076, 0.028, -0.033, 0.012, 0.020, 0.013), fuseCol, 0.10, 0.25, T_AMB+8, P.faults.fuseBlown ? 0 : 0.22, null, false, 'fuse30a');
        if (!P.faults.fuseBlown) {
          queuePart(meshes.flatBox, M.boxAt(chM, 0.076, 0.028, -0.0262, 0.0025, 0.013, 0.0014), C_STL, 0.96, 0.14, T_AMB+9, 0, null, false, 'fuse30a');
        }

        // 2b. REAL 1:1 50A/75mV HIGH-CURRENT BRASS SHUNT (FL-2, 58×20×16 mm) + INA226 16-BIT I2C MONITOR (20×19 mm)!
        const shT = T_AMB + 4 + sim.current * 0.48;
        const inaWarn = sim.sensors && sim.sensors.ina226 && sim.sensors.ina226.overcurrentWarn;
        addPickable('ina226', M.m4Pt(chM, [0.076, -0.040, -0.044]), 0.044, 2);
        addPickable('ina226', M.m4Pt(chM, [0.042, -0.088, -0.046]), 0.034, 2);
        // Black phenolic insulated shunt base + 2× M4 floor mounting screws
        queuePart(meshes.bevBox, M.boxAt(chM, 0.076, -0.040, -0.057, 0.020, 0.064, 0.005), [0.07,0.08,0.09,1], 0.12, 0.55, shT*0.8, 0, null, true, 'ina226');
        for (const syM of [-0.011, -0.069]) {
          queuePart(meshes.cyl, M.boxAt(chM, 0.076, syM, -0.0538, 0.0052, 0.0052, 0.0020), C_STL, 0.95, 0.16, shT*0.8, 0, null, false, 'ina226');
        }
        // Twin heavy machined brass terminal blocks + heavy copper M6 ring lugs + M6 hex bolts!
        for (const syB of [-0.020, -0.060]) {
          queuePart(meshes.bevBox, M.boxAt(chM, 0.076, syB, -0.048, 0.018, 0.014, 0.011), C_BRS, 0.94, 0.20, shT, 0, null, true, 'ina226');
          queuePart(meshes.cyl,    M.boxAt(chM, 0.076, syB, -0.0418, 0.0135, 0.0135, 0.0018), [0.85,0.52,0.22,1], 0.94, 0.18, shT, 0, null, false, 'ina226');
          queuePart(meshes.cyl,    M.boxAt(chM, 0.076, syB, -0.0402, 0.0118, 0.0118, 0.0016), C_STL, 0.94, 0.18, shT, 0, null, false, 'ina226');
          queuePart(meshes.hexNut, M.boxAt(chM, 0.076, syB, -0.0368, 0.010, 0.010, 0.0058), C_STL, 0.95, 0.16, shT, 0, null, true, 'ina226');
        }
        // 2x M3 brass Kelvin voltage-sense screws on inner shoulders of shunt
        for (const syK of [-0.027, -0.053]) {
          queuePart(meshes.cyl, M.boxAt(chM, 0.068, syK, -0.043, 0.005, 0.005, 0.005), C_BRS, 0.95, 0.18, shT, 0, null, false, 'ina226');
        }
        // 3x Precision copper-manganin 1.5 mOhm calibrated resistor blades spanning center of shunt!
        for (const sxM of [-0.005, 0.0, 0.005]) {
          queuePart(meshes.flatBox, M.boxAt(chM, 0.076 + sxM, -0.040, -0.046, 0.0024, 0.027, 0.007), [0.80,0.44,0.22,1], 0.92, 0.24, shT + 4, 0, null, true, 'ina226');
        }
        // Purple INA226 16-bit I2C Current/Power Monitor Breakout PCB (20 × 19 mm exact 1:1!)
        const ix = 0.042, iy = -0.088;
        for (const [ox, oy] of [[-0.008,-0.007],[0.008,-0.007],[-0.008,0.007],[0.008,0.007]]) {
          queuePart(meshes.cyl, M.boxAt(chM, ix+ox, iy+oy, -0.054, 0.003, 0.003, 0.009), C_BRS, 0.92, 0.22, T_AMB+6, 0, null, false, 'ina226');
        }
        queuePart(meshes.flatBox, M.boxAt(chM, ix, iy, -0.048, 0.020, 0.019, 0.0028), [1,1,1,1], 0.20, 0.40, T_AMB+8, 0, tex.ina226, true, 'ina226');
        // Green 2-pin Kelvin terminal block + MSOP-10 INA226 chip + status LED (cyan OK / red >22A alert!)
        queuePart(meshes.bevBox, M.boxAt(chM, ix + 0.003, iy + 0.007, -0.043, 0.011, 0.006, 0.007), [0.10,0.65,0.30,1], 0.12, 0.44, T_AMB+8, 0, null, true, 'ina226');
        queuePart(meshes.bevBox, M.boxAt(chM, ix, iy - 0.001, -0.0455, 0.005, 0.004, 0.002), C_BLK, 0.15, 0.45, T_AMB+10, 0, null, false, 'ina226');
        queuePart(meshes.flatBox, M.boxAt(chM, ix - 0.006, iy - 0.005, -0.0455, 0.003, 0.003, 0.002), inaWarn ? [1.0,0.16,0.16,1] : [0.16,0.94,0.88,1], 0.1, 0.2, T_AMB+8, 0.95, null, false, 'ina226');

        // 3. FRONT HIGH-CURRENT DRIVE BAY (x = +0.155): 2× BTS7960 IBT-2 (DATASHEET 50×50×30 mm!) + DC-DC 64×56×22 mm!
        const btsT = [sim.temp.btsL, sim.temp.btsR];
        const btsIds = ['btsL', 'btsR'];
        [0.108, -0.108].forEach((yB, bi) => {
          const bx = 0.155, bt = btsT[bi], inSign = bi === 0 ? -1 : 1, bid = btsIds[bi];
          addPickable(bid, M.m4Pt(chM, [bx, yB, -0.036]), 0.042, 3);
          // Sky-blue 2.0 mm silicone thermal pad (3.0 W/mK) conducting heatsink heat into 3.0 mm aluminum floor
          queuePart(meshes.flatBox, M.boxAt(chM, bx, yB, -0.0575, 0.052, 0.052, 0.0036), [0.24,0.68,0.96,1], 0.06, 0.62, bt*0.85, 0, null, false, bid);
          // 4× M3 brass standoffs + top stainless M3 screw heads clamping PCB cleanly onto heatsink!
          for (const [ox, oy] of [[-0.021,-0.021],[0.021,-0.021],[-0.021,0.021],[0.021,0.021]]) {
            queuePart(meshes.cyl, M.boxAt(chM, bx+ox, yB+oy, -0.046, 0.0048, 0.0048, 0.026), C_BRS, 0.92, 0.20, bt*0.6, 0, null, false, bid);
            queuePart(meshes.cyl, M.boxAt(chM, bx+ox, yB+oy, -0.0300, 0.0046, 0.0046, 0.0018), C_STL, 0.96, 0.14, bt*0.6, 0, null, false, bid);
          }
          // Datasheet 50×50×16 mm extruded 9-fin aluminum heatsink base underneath PCB
          queuePart(meshes.bevBox, M.boxAt(chM, bx, yB, -0.052, 0.050, 0.050, 0.0045), C_ALU, 0.92, 0.24, bt, 0, null, true, bid);
          for (let fi = -4; fi <= 4; fi++) {
            queuePart(meshes.flatBox, M.boxAt(chM, bx + fi * 0.0056, yB, -0.043, 0.0018, 0.048, 0.015), C_ALU, 0.92, 0.22, bt, 0, null, true, bid);
          }
          // REAL NTC 10K Ring-Lug Thermistor bolted to inner aluminum heatsink fin
          addPickable('bayclimate', M.m4Pt(chM, [bx, yB + inSign*0.028, -0.042]), 0.022, 3);
          queuePart(meshes.cyl, M.boxAt(chM, bx, yB + inSign*0.027, -0.042, 0.0075, 0.0075, 0.0028, Math.PI/2, 0, 0), C_STL, 0.95, 0.16, bt, 0, null, false, 'bayclimate');
          queuePart(meshes.bevBox, M.boxAt(chM, bx - 0.006, yB + inSign*0.028, -0.042, 0.009, 0.0038, 0.0038), C_BLK, 0.12, 0.55, bt*0.8, 0, null, false, 'bayclimate');
          // Royal-blue IBT-2 BTS7960 43A PCB (50×50×1.6 mm)
          queuePart(meshes.flatBox, M.boxAt(chM, bx, yB, -0.032, 0.050, 0.050, 0.0022), [1,1,1,1], 0.18, 0.42, bt, 0, tex.bts7960, true, bid);
          // 2× BTN7960B TO-263-7 Half-Bridge Power ICs + Center 74HC244D Buffer IC + 8-Pin Black Dupont Header!
          for (const cyIC of [-0.012, 0.012]) {
            queuePart(meshes.bevBox, M.boxAt(chM, bx + 0.001, yB + cyIC, -0.029, 0.010, 0.009, 0.0042), [0.07,0.08,0.10,1], 0.18, 0.42, bt+4, 0, null, false, bid);
            queuePart(meshes.flatBox, M.boxAt(chM, bx + 0.0065, yB + cyIC, -0.030, 0.0025, 0.0085, 0.0015), C_STL, 0.94, 0.18, bt+3, 0, null, false, bid);
          }
          queuePart(meshes.bevBox, M.boxAt(chM, bx + 0.014, yB, -0.0295, 0.006, 0.013, 0.0025), C_BLK, 0.16, 0.46, bt, 0, null, false, bid);
          // 8-pin Dupont header + mated black 8-pin female Dupont plug receiving ESP32 PWM loom!
          queuePart(meshes.bevBox, M.boxAt(chM, bx + 0.021, yB, -0.027, 0.005, 0.022, 0.008), C_BLK, 0.14, 0.50, bt*0.8, 0, null, false, bid);
          queuePart(meshes.bevBox, M.boxAt(chM, bx + 0.021, yB, -0.0215, 0.0056, 0.021, 0.0065), [0.06,0.07,0.09,1], 0.12, 0.54, bt*0.7, 0, null, false, bid);
          // Green 4-way KF128 screw terminal block (B+, B-, M+, M-) with 4 silver screws + crimped bootlace wire ferrules!
          queuePart(meshes.bevBox, M.boxAt(chM, bx - 0.019, yB, -0.025, 0.011, 0.040, 0.011), [0.10,0.62,0.28,1], 0.10, 0.45, bt*0.9, 0, null, true, bid);
          for (let ti = 0; ti < 4; ti++) {
            const tyF = yB - 0.015 + ti * 0.010;
            queuePart(meshes.cyl, M.boxAt(chM, bx - 0.019, tyF, -0.0185, 0.005, 0.005, 0.0025), C_STL, 0.94, 0.18, bt*0.85, 0, null, false, bid);
            queuePart(meshes.cyl, M.boxAt(chM, bx - 0.0255, tyF, -0.025, 0.0044, 0.0044, 0.0036, 0, Math.PI/2, 0), C_STL, 0.92, 0.22, bt*0.85, 0, null, false, bid);
          }
          // 2× Black 470µF 35V Electrolytic Capacitors (Ø10×13 mm) with bright aluminum tops
          for (const cyC of [-0.014, 0.014]) {
            queuePart(meshes.cyl, M.boxAt(chM, bx + 0.015, yB + cyC, -0.024, 0.010, 0.010, 0.013), [0.07,0.08,0.10,1], 0.22, 0.35, bt*0.85, 0, null, true, bid);
            queuePart(meshes.cyl, M.boxAt(chM, bx + 0.015, yB + cyC, -0.017, 0.009, 0.009, 0.0018), C_ALU, 0.94, 0.18, bt*0.85, 0, null, false, bid);
          }
          // Glowing red power LED on BTS7960 PCB (off when E-Stop / main power cut!)
          const btsOn = pwrOn && !estopOn && !P.faults.fuseBlown;
          queuePart(meshes.flatBox, M.boxAt(chM, bx + 0.002, yB + 0.020, -0.0305, 0.0038, 0.0038, 0.0025), btsOn ? [1.0,0.22,0.18,1] : [0.22,0.06,0.06,1], 0.1, 0.2, bt, btsOn ? 0.95 : 0, null, false, bid);
        });

        // Waterproof Die-Cast Aluminum DC-DC 12V -> 5V 5A (25W) Converter + Inline Blue INA219 (R100, Logic Branch!)
        addPickable('ina219', M.m4Pt(chM, [0.106, 0.008, -0.048]), 0.026, 3);
        for (const [ox, oy] of [[-0.010,-0.008],[0.010,-0.008],[-0.010,0.008],[0.010,0.008]]) {
          queuePart(meshes.cyl, M.boxAt(chM, 0.106+ox, 0.008+oy, -0.056, 0.0028, 0.0028, 0.008), C_BRS, 0.92, 0.20, T_AMB+6, 0, null, false, 'ina219');
        }
        queuePart(meshes.flatBox, M.boxAt(chM, 0.106, 0.008, -0.0505, 0.0255, 0.0223, 0.0020), [1,1,1,1], 0.20, 0.40, T_AMB+8, 0, tex.ina219, true, 'ina219');
        // Raised black R100 precision 0.1 Ohm SMD shunt + green 2-pin VIN+/VIN- screw terminal block!
        queuePart(meshes.bevBox, M.boxAt(chM, 0.106, 0.008, -0.0485, 0.0068, 0.0036, 0.0018), C_BLK, 0.16, 0.44, T_AMB+10, 0, null, false, 'ina219');
        queuePart(meshes.bevBox, M.boxAt(chM, 0.105, 0.000, -0.045, 0.015, 0.007, 0.008), [0.10,0.62,0.28,1], 0.12, 0.45, T_AMB+8, 0, null, true, 'ina219');
        for (const oxS of [-0.004, 0.004]) {
          queuePart(meshes.cyl, M.boxAt(chM, 0.105+oxS, 0.000, -0.0405, 0.0036, 0.0036, 0.002), C_STL, 0.94, 0.16, T_AMB+8, 0, null, false, 'ina219');
        }

        addPickable('dcdc', M.m4Pt(chM, [0.155, 0, -0.044]), 0.040, 3);
        queuePart(meshes.flatBox, M.boxAt(chM, 0.155, 0, -0.059, 0.068, 0.060, 0.0026), [0.24,0.68,0.96,1], 0.06, 0.62, T_AMB+14, 0, null, false, 'dcdc');
        queuePart(meshes.flatBox, M.boxAt(chM, 0.155, 0, -0.0565, 0.062, 0.054, 0.0035), [0.06,0.07,0.09,1], 0.14, 0.40, T_AMB+14, 0, null, false, 'dcdc');
        queuePart(meshes.bevBox, M.boxAt(chM, 0.155, 0, -0.0465, 0.064, 0.056, 0.019), [0.78,0.82,0.87,1], 0.88, 0.26, T_AMB+16, 0, null, true, 'dcdc');
        // 5 longitudinal die-cast heatsink cooling ribs along outer flanks of DC-DC module
        for (const rY of [-0.025, -0.021, 0.021, 0.025]) {
          queuePart(meshes.flatBox, M.boxAt(chM, 0.155, rY, -0.0362, 0.062, 0.0018, 0.0030), C_ALU, 0.90, 0.24, T_AMB+16, 0, null, false, 'dcdc');
        }
        queuePart(meshes.flatBox, M.boxAt(chM, 0.155, 0, -0.0362, 0.052, 0.038, 0.0018), [1,1,1,1], 0.18, 0.36, T_AMB+16, 0, tex.dcdc, false, 'dcdc');
        for (const [bxB, byB] of [[0.123,0.014],[0.123,-0.014],[0.187,0.014],[0.187,-0.014]]) {
          queuePart(meshes.cyl, M.boxAt(chM, bxB, byB, -0.045, 0.006, 0.006, 0.006, 0, Math.PI/2, 0), C_BLK, 0.12, 0.56, T_AMB+14, 0, null, false, 'dcdc');
        }
        for (const ey of [-0.034, 0.034]) {
          queuePart(meshes.bevBox, M.boxAt(chM, 0.155, ey, -0.056, 0.014, 0.014, 0.005), C_ALU, 0.88, 0.28, T_AMB+14, 0, null, false, 'dcdc');
          queuePart(meshes.hexNut, M.boxAt(chM, 0.155, ey, -0.052, 0.007, 0.007, 0.004), C_STL, 0.94, 0.18, T_AMB+14, 0, null, false, 'dcdc');
        }

        // 4. REAR CLEAN LOGIC & IMU ZONE: ESP32-WROOM-32 DevKitC on Green Screw Breakout (78×53×17 mm) — DATASHEET DETAIL!
        const espX = -0.195, espY = 0.088;
        addPickable('esp32', M.m4Pt(chM, [espX, espY, -0.044]), 0.046, 3);
        for (const [ox, oy] of [[-0.034,-0.022],[0.034,-0.022],[-0.034,0.022],[0.034,0.022]]) {
          queuePart(meshes.cyl, M.boxAt(chM, espX+ox, espY+oy, -0.054, 0.005, 0.005, 0.011), C_BRS, 0.92, 0.20, T_AMB+8, 0, null, false, 'esp32');
          queuePart(meshes.cyl, M.boxAt(chM, espX+ox, espY+oy, -0.0462, 0.0044, 0.0044, 0.0016), C_STL, 0.96, 0.14, T_AMB+8, 0, null, false, 'esp32');
        }
        queuePart(meshes.flatBox, M.boxAt(chM, espX, espY, -0.048, 0.078, 0.053, 0.0024), [1,1,1,1], 0.18, 0.42, T_AMB+12, 0, tex.esp32, true, 'esp32');
        // Twin green KF301 screw-terminal rows with 10 visible chrome micro-screws per side!
        for (const ty of [-0.022, 0.022]) {
          queuePart(meshes.bevBox, M.boxAt(chM, espX, espY + ty, -0.0425, 0.070, 0.008, 0.009), [0.10,0.62,0.28,1], 0.12, 0.45, T_AMB+10, 0, null, true, 'esp32');
          for (let si = 0; si < 10; si++) {
            queuePart(meshes.cyl, M.boxAt(chM, espX - 0.030 + si * 0.0066, espY + ty, -0.0378, 0.0030, 0.0030, 0.0015), C_STL, 0.94, 0.18, T_AMB+10, 0, null, false, 'esp32');
          }
        }
        // Raised black ESP32 DevKitC daughterboard (54×28 mm) + Silver ESP-WROOM-32 RF can + Gold PCB antenna + EN/BOOT micro-buttons!
        queuePart(meshes.flatBox, M.boxAt(chM, espX + 0.002, espY, -0.0435, 0.054, 0.028, 0.0020), [0.08,0.09,0.11,1], 0.16, 0.46, T_AMB+12, 0, null, false, 'esp32');
        queuePart(meshes.bevBox, M.boxAt(chM, espX - 0.012, espY, -0.0405, 0.018, 0.016, 0.0036), C_STL, 0.94, 0.18, T_AMB+14, 0, null, true, 'esp32');
        queuePart(meshes.flatBox, M.boxAt(chM, espX - 0.024, espY, -0.0422, 0.0055, 0.015, 0.0008), C_BRS, 0.90, 0.24, T_AMB+12, 0, null, false, 'esp32');
        for (const byBtn of [-0.007, 0.007]) {
          queuePart(meshes.bevBox, M.boxAt(chM, espX + 0.020, espY + byBtn, -0.0412, 0.0042, 0.0034, 0.0022), C_STL, 0.92, 0.20, T_AMB+12, 0, null, false, 'esp32');
          queuePart(meshes.cyl, M.boxAt(chM, espX + 0.020, espY + byBtn, -0.0398, 0.0022, 0.0022, 0.0014), C_BLK, 0.14, 0.45, T_AMB+12, 0, null, false, 'esp32');
        }
        queuePart(meshes.bevBox, M.boxAt(chM, espX + 0.027, espY, -0.0410, 0.0075, 0.0095, 0.0040), C_STL, 0.94, 0.18, T_AMB+12, 0, null, false, 'esp32');
        // Molded black USB-C plug boot seated cleanly in ESP32 USB-C receptacle (connects to floor-routed wireEspUsb!)
        queuePart(meshes.bevBox, M.boxAt(chM, espX + 0.035, espY, -0.0410, 0.0110, 0.0105, 0.0062), [0.08,0.09,0.11,1], 0.12, 0.50, T_AMB+8, 0, null, false, 'esp32');
        const espLed = pwrOn && !(P.hw && P.hw.espRebootT > 0);
        queuePart(meshes.flatBox, M.boxAt(chM, espX + 0.013, espY + 0.008, -0.0420, 0.0032, 0.0024, 0.0018), espLed ? [0.18,0.65,1.0,1] : [0.06,0.10,0.16,1], 0.1, 0.2, T_AMB+12, espLed ? 0.95 : 0, null, false, 'esp32');
        queuePart(meshes.flatBox, M.boxAt(chM, espX + 0.013, espY - 0.008, -0.0420, 0.0032, 0.0024, 0.0018), pwrOn ? [1.0,0.22,0.18,1] : [0.16,0.05,0.05,1], 0.1, 0.2, T_AMB+12, pwrOn ? 0.95 : 0, null, false, 'esp32');

        // GY-521 (MPU-6050) 6-Axis IMU Module (21 × 16 × 4 mm) on 4 mm Dark EVA Anti-Vibration Foam Pad — CLICKABLE!
        addPickable('imu', M.m4Pt(chM, [-0.190, -0.015, -0.050]), 0.034, 2);
        queuePart(meshes.flatBox, M.boxAt(chM, -0.190, -0.015, -0.057, 0.025, 0.020, 0.0045), [0.09,0.10,0.13,1], 0.04, 0.92, T_AMB+3, 0, null, false, 'imu');
        queuePart(meshes.bevBox, M.boxAt(chM, -0.190, -0.015, -0.053, 0.021, 0.016, 0.003), [0.10,0.34,0.84,1], 0.20, 0.42, T_AMB+6, 0, null, true, 'imu');
        queuePart(meshes.bevBox, M.boxAt(chM, -0.190, -0.015, -0.050, 0.005, 0.005, 0.002), C_BLK, 0.15, 0.45, T_AMB+7, 0, null, false, 'imu');
        queuePart(meshes.flatBox, M.boxAt(chM, -0.184, -0.012, -0.050, 0.003, 0.003, 0.002), [0.22,1.0,0.42,1], 0.1, 0.2, T_AMB+6, 0.95, null, false, 'imu');

        // Active 5V Piezo Buzzer (Ø12 × 9.5 mm black cylinder + white seal dot) beside ESP32 — CLICKABLE 'audio'!
        addPickable('audio', M.m4Pt(chM, [-0.155, 0.034, -0.053]), 0.024, 2);
        queuePart(meshes.cyl, M.boxAt(chM, -0.155, 0.034, -0.053, 0.013, 0.013, 0.010), C_BLK, 0.14, 0.44, T_AMB+4, 0, null, true, 'audio');
        queuePart(meshes.cyl, M.boxAt(chM, -0.155, 0.034, -0.0475, 0.004, 0.004, 0.0015), C_WHT, 0.1, 0.5, T_AMB+4, 0, null, false, 'audio');

        // ========== USER'S REAL MODULES: SIM800L (Red + Helix Antenna + 1000uF), NRF24L01+ (Black + Gold Antenna), 2× MH Mini-360! ==========
        // 1) Crimson-Red SIM800L GSM/GPRS Module (25×23 mm) + Real 3D Helical Spring Antenna + 1000µF Electrolytic Cap!
        const simX = -0.226, simY = 0.022;
        addPickable('sim800l', M.m4Pt(chM, [simX, simY, -0.044]), 0.028, 3);
        for (const [ox, oy] of [[-0.010,-0.009],[0.010,-0.009],[-0.010,0.009],[0.010,0.009]]) {
          queuePart(meshes.cyl, M.boxAt(chM, simX+ox, simY+oy, -0.056, 0.0026, 0.0026, 0.008), C_BRS, 0.92, 0.20, T_AMB+6, 0, null, false, 'sim800l');
        }
        queuePart(meshes.flatBox, M.boxAt(chM, simX, simY, -0.051, 0.025, 0.023, 0.0022), [1,1,1,1], 0.22, 0.38, T_AMB+10, 0, tex.sim800l, true, 'sim800l');
        queuePart(meshes.bevBox, M.boxAt(chM, simX, simY, -0.0485, 0.015, 0.014, 0.0028), C_STL, 0.94, 0.18, T_AMB+14, 0, null, true, 'sim800l');
        // Real 3D 7-turn copper-nickel helical spring antenna soldered on corner pad!
        queuePart(meshes.simHelix, M.m4Mul(chM, M.m4Trans(simX - 0.009, simY + 0.008, -0.050)), [0.88,0.68,0.34,1], 0.94, 0.18, T_AMB+6, 0, null, true, 'sim800l');
        // Dedicated 1000µF 16V Electrolytic Capacitor (Ø10×16 mm) right beside SIM800L VCC/GND (prevents 2A SMS brownout!)
        queuePart(meshes.cyl, M.boxAt(chM, simX + 0.014, simY + 0.015, -0.050, 0.010, 0.010, 0.016), [0.06,0.08,0.12,1], 0.22, 0.35, T_AMB+8, 0, null, true, 'sim800l');
        queuePart(meshes.cyl, M.boxAt(chM, simX + 0.014, simY + 0.015, -0.0415, 0.009, 0.009, 0.0018), C_ALU, 0.94, 0.18, T_AMB+8, 0, null, false, 'sim800l');
        // Authentic SIM800L Red NET LED (1 brief flash every 3s = 2G Registered, rapid blink during SMS TX!)
        const gsmTxNow = pwrOn && P.hw && P.hw.gsmTxT > 0;
        const gsmLedOn = pwrOn && !P.faults.fuseBlown && (gsmTxNow ? (Math.sin(sim.simTime * 24) > 0) : ((sim.simTime % 3.0) < 0.22));
        queuePart(meshes.flatBox, M.boxAt(chM, simX + 0.009, simY - 0.008, -0.049, 0.0028, 0.0028, 0.0018), gsmLedOn ? [1.0,0.16,0.16,1] : [0.22,0.04,0.04,1], 0.1, 0.2, null, gsmLedOn ? 1.0 : 0, null, false, 'sim800l');

        // 2) Matte-Black NRF24L01+ 2.4 GHz SPI Transceiver (29×15 mm) seated on Real 3.3V Adapter Socket Base + Brass Standoffs (zero floating!)
        const nrfX = -0.138, nrfY = 0.088;
        addPickable('nrf24', M.m4Pt(chM, [nrfX, nrfY, -0.046]), 0.028, 3);
        for (const oyN of [-0.011, 0.011]) {
          queuePart(meshes.cyl, M.boxAt(chM, nrfX, nrfY + oyN, -0.056, 0.0032, 0.0032, 0.008), C_BRS, 0.92, 0.20, T_AMB+5, 0, null, false, 'nrf24');
        }
        queuePart(meshes.bevBox, M.boxAt(chM, nrfX, nrfY, -0.0515, 0.017, 0.026, 0.0052), [0.09,0.10,0.12,1], 0.16, 0.48, T_AMB+5, 0, null, true, 'nrf24');
        queuePart(meshes.flatBox, M.boxAt(chM, nrfX, nrfY, -0.048, 0.015, 0.029, 0.0020, 0, 0, Math.PI/2), [1,1,1,1], 0.22, 0.38, T_AMB+6, 0, tex.nrf24, true, 'nrf24');
        queuePart(meshes.bevBox, M.boxAt(chM, nrfX - 0.003, nrfY - 0.004, -0.046, 0.004, 0.007, 0.0025), C_STL, 0.94, 0.18, T_AMB+6, 0, null, false, 'nrf24');
        queuePart(meshes.bevBox, M.boxAt(chM, nrfX - 0.004, nrfY + 0.008, -0.0445, 0.005, 0.010, 0.006), C_BLK, 0.14, 0.48, T_AMB+6, 0, null, false, 'nrf24');
        // Tiny yellow 10µF decoupling cap right on NRF24 VCC/GND pins!
        queuePart(meshes.cyl, M.boxAt(chM, nrfX + 0.003, nrfY + 0.010, -0.0445, 0.0045, 0.0045, 0.006), [0.95,0.78,0.10,1], 0.18, 0.36, T_AMB+6, 0, null, false, 'nrf24');

        // 3) 2× Emerald-Green MH Mini-360 (MP2307) Buck Converters seated on 4 mm Black Insulating EVA Mounting Pads (zero floating!)
        addPickable('mini360', M.m4Pt(chM, [-0.165, -0.032, -0.052]), 0.026, 3);
        for (const myM360 of [-0.022, -0.042]) {
          queuePart(meshes.flatBox, M.boxAt(chM, -0.165, myM360, -0.0578, 0.019, 0.013, 0.0048), [0.07,0.08,0.10,1], 0.04, 0.90, T_AMB+5, 0, null, false, 'mini360');
          queuePart(meshes.flatBox, M.boxAt(chM, -0.165, myM360, -0.0545, 0.017, 0.011, 0.0018), [1,1,1,1], 0.20, 0.40, T_AMB+10, 0, tex.mini360, true, 'mini360');
          // Square shielded 4R7 SMD inductor + tiny brass trimpot voltage adjuster!
          queuePart(meshes.bevBox, M.boxAt(chM, -0.167, myM360, -0.0522, 0.0052, 0.0052, 0.0028), [0.16,0.18,0.22,1], 0.35, 0.45, T_AMB+12, 0, null, false, 'mini360');
          queuePart(meshes.cyl, M.boxAt(chM, -0.160, myM360 + 0.002, -0.0525, 0.0032, 0.0032, 0.0018), C_BRS, 0.94, 0.18, T_AMB+10, 0, null, false, 'mini360');
        }

        // Royal-Blue DS3231 RTC Module (38 × 22 mm) + SOIC-16 Chip + Chrome CR2032 Coin Cell with Clip — CLICKABLE 'bayclimate'!
        addPickable('bayclimate', M.m4Pt(chM, [-0.195, -0.070, -0.049]), 0.036, 2);
        for (const [ox, oy] of [[-0.015,-0.008],[0.015,-0.008],[-0.015,0.008],[0.015,0.008]]) {
          queuePart(meshes.cyl, M.boxAt(chM, -0.195+ox, -0.070+oy, -0.056, 0.003, 0.003, 0.008), C_BRS, 0.92, 0.20, T_AMB+4, 0, null, false, 'bayclimate');
        }
        queuePart(meshes.flatBox, M.boxAt(chM, -0.195, -0.070, -0.051, 0.038, 0.022, 0.0022), [1,1,1,1], 0.20, 0.40, T_AMB+5, 0, tex.ds3231, true, 'bayclimate');
        queuePart(meshes.bevBox, M.boxAt(chM, -0.206, -0.070, -0.0485, 0.010, 0.0075, 0.0025), C_BLK, 0.16, 0.46, T_AMB+5, 0, null, false, 'bayclimate');
        queuePart(meshes.cyl, M.boxAt(chM, -0.186, -0.070, -0.047, 0.021, 0.021, 0.0045), [0.10,0.11,0.13,1], 0.14, 0.46, T_AMB+4, 0, null, false, 'bayclimate');
        queuePart(meshes.cyl, M.boxAt(chM, -0.186, -0.070, -0.045, 0.0195, 0.0195, 0.0032), C_STL, 0.96, 0.12, T_AMB+4, 0, null, true, 'bayclimate');
        queuePart(meshes.flatBox, M.boxAt(chM, -0.186, -0.070, -0.0430, 0.020, 0.0045, 0.0010), C_STL, 0.96, 0.14, T_AMB+4, 0, null, false, 'bayclimate');
        queuePart(meshes.flatBox, M.boxAt(chM, -0.209, -0.064, -0.049, 0.0028, 0.0028, 0.0018), pwrOn ? [1.0,0.22,0.18,1] : [0.2,0.05,0.05,1], 0.1, 0.2, T_AMB+5, pwrOn ? 0.90 : 0, null, false, 'bayclimate');

        // Iconic White DHT22 / AM2302 Bay Temp & Humidity Sensor (25 × 15 × 7.7 mm) + Top Mounting Ear — CLICKABLE 'bayclimate'!
        addPickable('bayclimate', M.m4Pt(chM, [-0.215, -0.138, -0.038]), 0.034, 2);
        queuePart(meshes.bevBox, M.boxAt(chM, -0.215, -0.138, -0.039, 0.015, 0.008, 0.021), [1,1,1,1], 0.06, 0.42, T_AMB+5, 0, tex.dht22, true, 'bayclimate');
        queuePart(meshes.bevBox, M.boxAt(chM, -0.215, -0.138, -0.0265, 0.011, 0.003, 0.0055), C_WHT, 0.06, 0.44, T_AMB+5, 0, null, false, 'bayclimate');
        queuePart(meshes.cyl, M.boxAt(chM, -0.215, -0.138, -0.0265, 0.0035, 0.0035, 0.0036, Math.PI/2, 0, 0), [0.16,0.18,0.22,1], 0.2, 0.7, T_AMB+4, 0, null, false, 'bayclimate');
        queuePart(meshes.bevBox, M.boxAt(chM, -0.215, -0.138, -0.053, 0.011, 0.005, 0.007), C_BLK, 0.12, 0.48, T_AMB+4, 0, null, false, 'bayclimate');

        // Dark-Blue XY-MOS Dual-MOSFET Electronic E-Stop Power Switch (34×17 mm) on 4× Brass M2.5 Standoffs + 2× AOD4184 + White PC817!
        addPickable('xymos', M.m4Pt(chM, [-0.168, -0.126, -0.048]), 0.028, 3);
        const xyActive = pwrOn && !estopOn && !P.faults.fuseBlown;
        for (const [oxX, oyX] of [[-0.014,-0.006],[0.014,-0.006],[-0.014,0.006],[0.014,0.006]]) {
          queuePart(meshes.cyl, M.boxAt(chM, -0.168 + oxX, -0.126 + oyX, -0.056, 0.0028, 0.0028, 0.009), C_BRS, 0.92, 0.20, T_AMB+6, 0, null, false, 'xymos');
        }
        queuePart(meshes.flatBox, M.boxAt(chM, -0.168, -0.126, -0.051, 0.034, 0.017, 0.0022), [1,1,1,1], 0.20, 0.40, T_AMB+8, 0, tex.xymos, true, 'xymos');
        for (const oxM of [-0.004, 0.004]) {
          queuePart(meshes.bevBox, M.boxAt(chM, -0.168 + oxM, -0.123, -0.0485, 0.006, 0.006, 0.0025), C_BLK, 0.18, 0.42, T_AMB+10, 0, null, false, 'xymos');
          queuePart(meshes.flatBox, M.boxAt(chM, -0.168 + oxM, -0.1195, -0.0492, 0.005, 0.002, 0.0012), C_STL, 0.94, 0.18, T_AMB+10, 0, null, false, 'xymos');
        }
        queuePart(meshes.bevBox, M.boxAt(chM, -0.168, -0.131, -0.0485, 0.005, 0.0045, 0.0028), C_WHT, 0.10, 0.38, T_AMB+8, 0, null, false, 'xymos');
        for (const ox of [-0.013, 0.013]) {
          queuePart(meshes.bevBox, M.boxAt(chM, -0.168+ox, -0.126, -0.046, 0.007, 0.014, 0.008), [0.10,0.62,0.28,1], 0.12, 0.44, T_AMB+8, 0, null, false, 'xymos');
        }
        queuePart(meshes.flatBox, M.boxAt(chM, -0.168, -0.120, -0.049, 0.0032, 0.0032, 0.002), !pwrOn ? [0.12,0.14,0.16,1] : (xyActive ? [0.14,0.96,0.48,1] : [1.0,0.18,0.18,1]), 0.1, 0.2, T_AMB+8, pwrOn ? 0.95 : 0, null, false, 'xymos');

        // 6× Self-Adhesive 18×18 mm Black Cable-Tie Anchor Pads + Nylon Zip-Ties neatly clamping floor wire corridors!
        for (const [cx, cy] of [[-0.115,0.146],[0.015,0.148],[0.105,0.145],[-0.115,-0.146],[0.015,-0.148],[-0.085,-0.116]]) {
          queuePart(meshes.flatBox, M.boxAt(chM, cx, cy, -0.0585, 0.016, 0.016, 0.003), [0.12,0.14,0.17,1], 0.10, 0.56, T_AMB+3, 0, null, false, 'terminals');
          queuePart(meshes.flatBox, M.boxAt(chM, cx, cy, -0.053, 0.004, 0.018, 0.009), [0.05,0.06,0.07,1], 0.08, 0.52, T_AMB+3, 0, null, false, 'terminals');
        }
        // 2× True-Scale Clip-on Black Cylindrical Ferrite EMI Choke Beads (Ø8.5 × 15 mm) seated DIRECTLY on floor-routed ESP32 USB-C & vertical DC-DC 5V Rail!
        queuePart(meshes.cyl, M.boxAt(chM, 0.015, 0.146, -0.052, 0.0085, 0.0085, 0.015, 0, Math.PI/2, 0), [0.08,0.09,0.11,1], 0.18, 0.48, T_AMB+6, 0, null, true, 'terminals');
        queuePart(meshes.cyl, M.boxAt(chM, 0.168, 0.055,  0.022, 0.0082, 0.0082, 0.014), [0.08,0.09,0.11,1], 0.18, 0.48, T_AMB+8, 0, null, true, 'terminals');

        // Dual Symmetrical 40×40×10 mm 12V Brushless Exhaust Fans seated FLUSH inside the punched Ø38 mm rear wall holes (L & R, independent NTC RPM!)
        queueRearFan4010(chM, -0.2535,  0.102, 0.015, sim.bayFanAngleL, sim.bayFanRpmL);
        queueRearFan4010(chM, -0.2535, -0.102, 0.015, sim.bayFanAngleR, sim.bayFanRpmR);

        // Red Bay-Floor Water Leak Sensor PCB (40×16 mm with gold sensing combs) + Rubber Duckbill Condensate Drain Valve!
        const wlSens = sim.sensors && sim.sensors.waterLeak;
        addPickable('waterSensor', M.m4Pt(chM, [-0.105, -0.024, -0.056]), 0.028, 3);
        queuePart(meshes.flatBox, M.boxAt(chM, -0.105, -0.024, -0.0585, 0.040, 0.016, 0.0020), [1,1,1,1], 0.24, 0.36, T_AMB+4, 0, tex.waterSensor, true, 'waterSensor');
        queuePart(meshes.flatBox, M.boxAt(chM, -0.120, -0.024, -0.0565, 0.004, 0.004, 0.0025), (wlSens && wlSens.alarm) ? [1.0,0.16,0.16,1] : [0.14,0.92,0.46,1], 0.1, 0.2, null, pwrOn ? 0.95 : 0, null, false, 'waterSensor');
        queuePart(meshes.wireWaterSens, chM, [0.16,0.72,0.96,1], 0.08, 0.48, T_AMB+4, 0, null, false, 'waterSensor');
        // Matte-black rubber condensate drain valve seated flush in lowest floor pocket next to Water Leak Sensor
        queuePart(meshes.cyl, M.boxAt(chM, -0.140, -0.024, -0.0595, 0.011, 0.011, 0.0045), [0.06,0.07,0.09,1], 0.08, 0.82, T_AMB+2, 0, null, false, 'breatherValve');
        queuePart(meshes.cyl, M.boxAt(chM, -0.140, -0.024, -0.0570, 0.005, 0.005, 0.0015), [0.02,0.03,0.04,1], 0.1, 0.9, T_AMB+2, 0, null, false, 'breatherValve');

        // Internal 1.5 mm Brushed Aluminum Cooling Airflow Baffles (full-height vane seated flush onto bolted floor L-flange — zero gap!)
        addPickable('airBaffle', M.m4Pt(chM, [0.200, 0.095, -0.029]), 0.034, 2);
        for (const s of [1, -1]) {
          // Angled 1.5 mm aluminum front corner scoop vane (z in [-0.058, 0.000], welded/bent seamlessly onto floor foot!)
          queuePart(meshes.flatBox, M.boxAt(chM, 0.200, s * 0.095, -0.029, 0.030, 0.0020, 0.058, 0, 0, s * 0.48), C_ALU, 0.90, 0.24, T_AMB+6, 0, null, true, 'airBaffle');
          queuePart(meshes.flatBox, M.boxAt(chM, 0.200, s * 0.095, -0.0585, 0.028, 0.012, 0.0022, 0, 0, s * 0.48), C_ALU, 0.90, 0.24, T_AMB+5, 0, null, false, 'airBaffle');
          queuePart(meshes.cyl,     M.boxAt(chM, 0.200, s * 0.095, -0.0565, 0.0046, 0.0046, 0.0022), C_STL, 0.95, 0.16, T_AMB+5, 0, null, false, 'airBaffle');
        }
        // Symmetrical Left & Right upper rear collector vanes steering warm BTS7960 air cleanly around centered E-Stop into Fan L & Fan R!
        for (const s of [1, -1]) {
          queuePart(meshes.bevBox, M.boxAt(chM, -0.185, s * 0.058, 0.015, 0.082, 0.0020, 0.032, 0, 0, s * -0.18), C_ALU, 0.90, 0.24, T_AMB+9, 0, null, true, 'airBaffle');
          queuePart(meshes.flatBox, M.boxAt(chM, -0.226, s * 0.066, 0.015, 0.008, 0.012, 0.032), C_ALU, 0.90, 0.24, T_AMB+8, 0, null, false, 'airBaffle');
        }

        queuePart(meshes.bevBox, M.boxAt(chM, -0.238, 0.0, 0.015, 0.032, 0.028, 0.030), [0.16,0.18,0.22,1], 0.15, 0.48, T_AMB+4, 0, null, true, 'estop');
        if (exp > 0.12) {
          queuePart(meshes.cyl, M.boxAt(chM, estopX - 0.003, 0.0, 0.015, 0.028, 0.028, 0.016, 0, Math.PI/2, 0), C_RED, 0.10, 0.32, T_AMB+2, estopOn ? 0.55 : 0, null, true, 'estop');
        }
        // Rear Interior Body of Amass XT60E-M (y=+0.114, z=-0.034): Yellow rear block + 2× M3 inner locknuts + Gold solder cups + Red/Black heat-shrink sleeves!
        queuePart(meshes.bevBox, M.boxAt(chM, -0.254, 0.114, -0.034, 0.008, 0.0156, 0.0082), [0.96,0.76,0.06,1], 0.14, 0.36, T_AMB+3, 0, null, false, 'xt60');
        for (const dyM of [-0.0110, 0.0110]) {
          queuePart(meshes.hexNut, M.boxAt(chM, -0.256, 0.114 + dyM, -0.034, 0.0056, 0.0056, 0.0026, 0, Math.PI/2, 0), C_STL, 0.95, 0.16, T_AMB+2, 0, null, false, 'xt60');
        }
        queuePart(meshes.cyl, M.boxAt(chM, -0.247, 0.118, -0.034, 0.0044, 0.0044, 0.0068, 0, Math.PI/2, 0), C_RED, 0.08, 0.48, T_AMB+4, 0, null, false, 'xt60');
        queuePart(meshes.cyl, M.boxAt(chM, -0.247, 0.110, -0.034, 0.0044, 0.0044, 0.0068, 0, Math.PI/2, 0), C_BLK, 0.08, 0.50, T_AMB+4, 0, null, false, 'xt60');
        // Rear Interior Body of KCD4-201N Main Power Switch (y=-0.114, z=-0.036): Black PA66 housing + 4× 6.3mm brass Faston spade terminals + insulated crimp boots!
        queuePart(meshes.bevBox, M.boxAt(chM, -0.250, -0.114, -0.036, 0.015, 0.020, 0.026), [0.09,0.10,0.13,1], 0.14, 0.48, T_AMB+3, 0, null, true, 'powerSwitch');
        for (const [syT, szT, bootC] of [[0.0042, 0.0052, C_RED], [-0.0042, 0.0052, C_RED], [0.0042, -0.0052, C_RED], [-0.0042, -0.0052, C_BLK]]) {
          queuePart(meshes.flatBox, M.boxAt(chM, -0.240, -0.114 + syT, -0.036 + szT, 0.0065, 0.0014, 0.0056), C_BRS, 0.94, 0.18, T_AMB+4, 0, null, false, 'powerSwitch');
          queuePart(meshes.bevBox,  M.boxAt(chM, -0.237, -0.114 + syT, -0.036 + szT, 0.0055, 0.0036, 0.0066), bootC, 0.10, 0.45, T_AMB+4, 0, null, false, 'powerSwitch');
        }

        // 5. 2× STRUCTURAL THREADED M8 STEEL CROSS-RODS + FULL-HEIGHT FLOOR-BOLTED CNC ALUMINUM PILLOW-BLOCK STANCHIONS + BRONZE BUSHINGS & M8 LOCKNUTS!
        for (const rx of [0.060, -0.135]) {
          queuePart(meshes.cyl, M.boxAt(chM, rx, 0, 0.016, 0.008, 0.008, 0.36, Math.PI/2, 0, 0), [1,1,1,1], 0.94, 0.18, T_AMB+2, 0, tex.threadM8, true, 'powerbay');
          for (const s of [1, -1]) {
            // Bolted CNC floor mounting foot (flush on 3.0 mm aluminum baseplate z=-0.058) + 2× M4 socket bolts
            queuePart(meshes.bevBox, M.boxAt(chM, rx, s * 0.156, -0.058, 0.034, 0.022, 0.004), C_ALU, 0.90, 0.24, T_AMB+2, 0, null, true, 'powerbay');
            for (const dxF of [-0.011, 0.011]) {
              queuePart(meshes.cyl, M.boxAt(chM, rx + dxF, s * 0.156, -0.055, 0.0056, 0.0056, 0.0024), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false, 'powerbay');
            }
            // Full-height CNC aluminum vertical structural pillar rising from floor foot (-0.058) straight up to bearing eye (+0.016)!
            queuePart(meshes.bevBox, M.boxAt(chM, rx, s * 0.158, -0.021, 0.020, 0.012, 0.074), C_ALU, 0.90, 0.24, T_AMB+2, 0, null, true, 'powerbay');
            // Rounded CNC bearing boss eye + bronze sleeve bushing + Stainless M8 DIN 125 washer & DIN 985 Nyloc jam nut!
            queuePart(meshes.cyl,    M.boxAt(chM, rx, s * 0.156, 0.016, 0.024, 0.024, 0.016, Math.PI/2, 0, 0), C_ALU, 0.90, 0.22, T_AMB+2, 0, null, true, 'powerbay');
            queuePart(meshes.cyl,    M.boxAt(chM, rx, s * 0.147, 0.016, 0.0135, 0.0135, 0.003, Math.PI/2, 0, 0), C_BRS, 0.94, 0.18, T_AMB+2, 0, null, false, 'powerbay');
            queuePart(meshes.cyl,    M.boxAt(chM, rx, s * 0.1447, 0.016, 0.0160, 0.0160, 0.0016, Math.PI/2, 0, 0), C_STL, 0.95, 0.16, T_AMB+2, 0, null, false, 'powerbay');
            queuePart(meshes.hexNut, M.boxAt(chM, rx, s * 0.1405, 0.016, 0.0130, 0.0130, 0.0068, Math.PI/2, 0, 0), C_STL, 0.95, 0.16, T_AMB+2, 0, null, false, 'powerbay');
            queuePart(meshes.cyl,    M.boxAt(chM, rx, s * 0.1364, 0.016, 0.0108, 0.0108, 0.0014, Math.PI/2, 0, 0), [0.12,0.44,0.88,1], 0.12, 0.45, T_AMB+2, 0, null, false, 'powerbay');
          }
        }

        // 6. REAL 3D CURVED SILICONE INTERNAL WIRING HARNESSES (100% Point-to-Point Electrically Authentic!)
        // Main +12V chain (Battery -> 30A Fuse -> +12V Busbar) & Main GND chain (Battery -> 50A/75mV Shunt -> GND Busbar)
        queuePart(meshes.wireBatPos,   chM, C_RED, 0.08, 0.42, sim.temp.battery, 0, null, false, 'powerbay');
        queuePart(meshes.wireFuseBus,  chM, C_RED, 0.08, 0.42, sim.temp.battery, 0, null, false, 'powerbay');
        queuePart(meshes.wireBatNeg,   chM, C_BLK, 0.08, 0.45, sim.temp.battery, 0, null, false, 'ina226');
        queuePart(meshes.wireShuntGnd, chM, C_BLK, 0.08, 0.45, sim.temp.battery, 0, null, false, 'ina226');
        // INA226 4-wire Kelvin differential sense leads + I2C bus to ESP32
        queuePart(meshes.wireInaSensA, chM, [0.96,0.62,0.12,1], 0.08, 0.45, T_AMB+6, 0, null, false, 'ina226');
        queuePart(meshes.wireInaSensB, chM, [0.96,0.88,0.20,1], 0.08, 0.45, T_AMB+6, 0, null, false, 'ina226');
        queuePart(meshes.wireInaI2c,   chM, [0.68,0.32,0.96,1], 0.08, 0.48, T_AMB+6, 0, null, false, 'ina226');
        // BOTH +12V (Red) & GND (Black) feeds to BOTH BTS7960 Left & BTS7960 Right!
        queuePart(meshes.wireBusBtsLP, chM, C_RED, 0.08, 0.42, sim.temp.btsL*0.8, 0, null, false, 'powerbay');
        queuePart(meshes.wireBusBtsLN, chM, C_BLK, 0.08, 0.45, sim.temp.btsL*0.8, 0, null, false, 'powerbay');
        queuePart(meshes.wireBusBtsRP, chM, C_RED, 0.08, 0.42, sim.temp.btsR*0.8, 0, null, false, 'powerbay');
        queuePart(meshes.wireBusBtsRN, chM, C_BLK, 0.08, 0.45, sim.temp.btsR*0.8, 0, null, false, 'powerbay');
        // BTS7960 M+/M- Motor Output Pairs -> Left & Right Hull Side Grommets!
        queuePart(meshes.wireMotOutL1, chM, [0.96,0.74,0.12,1], 0.08, 0.44, sim.temp.btsL*0.85, 0, null, false, 'powerbay');
        queuePart(meshes.wireMotOutL2, chM, [0.14,0.48,0.92,1], 0.08, 0.44, sim.temp.btsL*0.85, 0, null, false, 'powerbay');
        queuePart(meshes.wireMotOutR1, chM, [0.96,0.74,0.12,1], 0.08, 0.44, sim.temp.btsR*0.85, 0, null, false, 'powerbay');
        queuePart(meshes.wireMotOutR2, chM, [0.14,0.48,0.92,1], 0.08, 0.44, sim.temp.btsR*0.85, 0, null, false, 'powerbay');
        // DC-DC 12V->5V Input (via INA219 R100!) & Regulated 5V Rail -> RPi 5
        queuePart(meshes.wireBusDcdcR,  chM, C_RED, 0.08, 0.42, T_AMB+10, 0, null, false, 'ina219');
        queuePart(meshes.wireIna219Out, chM, C_RED, 0.08, 0.42, T_AMB+10, 0, null, false, 'ina219');
        queuePart(meshes.wireIna219I2c, chM, [0.22,0.58,0.98,1], 0.08, 0.48, T_AMB+6, 0, null, false, 'ina219');
        queuePart(meshes.wireBusDcdcB,   chM, C_BLK, 0.08, 0.45, T_AMB+10, 0, null, false, 'dcdc');
        queuePart(meshes.wireDcdcRpi,    chM, [0.96,0.78,0.12,1], 0.08, 0.42, T_AMB+12, 0, null, false, 'dcdc');
        queuePart(meshes.wireDcdcRpiGnd, chM, C_BLK, 0.08, 0.45, T_AMB+12, 0, null, false, 'dcdc');
        // TB-1504 Left & Right Barrier Terminal Block Distribution Taps
        queuePart(meshes.wireTbTapL,     chM, C_RED, 0.08, 0.44, T_AMB+5, 0, null, false, 'terminals');
        queuePart(meshes.wireTbTapR,     chM, C_BLK, 0.08, 0.45, T_AMB+5, 0, null, false, 'terminals');
        // User's Real Modules Wiring: 2× MH Mini-360 (4.1V SIM800L & 5.0V ESP32), SIM800L UART, & NRF24L01+ short SPI!
        queuePart(meshes.wireMiniIn,    chM, C_RED, 0.08, 0.44, T_AMB+8, 0, null, false, 'mini360');
        queuePart(meshes.wireMiniSim,   chM, [0.96,0.54,0.12,1], 0.08, 0.44, T_AMB+9, 0, null, false, 'sim800l');
        queuePart(meshes.wireSimUart,   chM, [0.94,0.84,0.22,1], 0.08, 0.48, T_AMB+6, 0, null, false, 'sim800l');
        queuePart(meshes.wireMiniEsp,   chM, [0.96,0.78,0.14,1], 0.08, 0.45, T_AMB+7, 0, null, false, 'mini360');
        queuePart(meshes.wireNrfSpi,    chM, [0.32,0.78,0.48,1], 0.08, 0.48, T_AMB+6, 0, null, false, 'nrf24');
        // ESP32 PWM Control, USB-C Data -> RPi 5, MPU-6050 I2C Ribbon, & Hall-Encoder Bundles!
        queuePart(meshes.wireEspPwm,   chM, [0.18,0.58,0.96,1], 0.08, 0.48, T_AMB+8, 0, null, false, 'powerbay');
        queuePart(meshes.wireEspPwmR,  chM, [0.18,0.74,0.44,1], 0.08, 0.48, T_AMB+8, 0, null, false, 'powerbay');
        queuePart(meshes.wireEspUsb,   chM, [0.12,0.13,0.16,1], 0.08, 0.50, T_AMB+8, 0, null, false, 'powerbay');
        queuePart(meshes.wireImuI2c,   chM, [0.96,0.52,0.14,1], 0.08, 0.48, T_AMB+6, 0, null, false, 'imu');
        queuePart(meshes.wireHallL,    chM, [0.46,0.50,0.56,1], 0.08, 0.52, T_AMB+6, 0, null, false, 'powerbay');
        queuePart(meshes.wireHallR,    chM, [0.46,0.50,0.56,1], 0.08, 0.52, T_AMB+6, 0, null, false, 'powerbay');
        // Rear Panel Safety & Auxiliary Wiring: E-Stop Loop, Rear XT60E-M Charge Port + Rear KCD4 Main Power Switch, & Dual 40mm Fans!
        queuePart(meshes.wireEstopA,   chM, [0.88,0.16,0.16,1], 0.08, 0.44, T_AMB+5, 0, null, false, 'powerbay');
        queuePart(meshes.wireEstopB,   chM, [0.76,0.12,0.12,1], 0.08, 0.44, T_AMB+5, 0, null, false, 'powerbay');
        queuePart(meshes.wireXt60Pos,  chM, C_RED, 0.08, 0.42, T_AMB+4, 0, null, false, 'xt60');
        queuePart(meshes.wireXt60Neg,  chM, C_BLK, 0.08, 0.45, T_AMB+4, 0, null, false, 'xt60');
        queuePart(meshes.wireSwIn,     chM, C_RED, 0.08, 0.42, T_AMB+4, 0, null, false, 'powerSwitch');
        queuePart(meshes.wireSwOut,    chM, [0.88,0.28,0.14,1], 0.08, 0.44, T_AMB+4, 0, null, false, 'powerSwitch');
        queuePart(meshes.wireFanPwr,   chM, [0.85,0.20,0.20,1], 0.08, 0.48, T_AMB+6, 0, null, false, 'fanRear');
        queuePart(meshes.wireFanPwrR,  chM, [0.85,0.20,0.20,1], 0.08, 0.48, T_AMB+6, 0, null, false, 'fanRear');
        // New Radio-Amateur Sensor Wires: 2× NTC 10K Heatsink Leads, DHT22 3-Wire, DS3231 RTC I2C Ribbon, & Front Cliff/Headlight Bulkhead Continuations!
        queuePart(meshes.wireNtcL,     chM, [0.92,0.94,0.96,1], 0.08, 0.50, sim.temp.btsL*0.7, 0, null, false, 'bayclimate');
        queuePart(meshes.wireNtcR,     chM, [0.92,0.94,0.96,1], 0.08, 0.50, sim.temp.btsR*0.7, 0, null, false, 'bayclimate');
        queuePart(meshes.wireDht22,    chM, [0.16,0.82,0.88,1], 0.08, 0.48, T_AMB+5, 0, null, false, 'bayclimate');
        queuePart(meshes.wireRtcI2c,   chM, [0.96,0.74,0.14,1], 0.08, 0.48, T_AMB+5, 0, null, false, 'bayclimate');
        queuePart(meshes.wireCliffInL, chM, [0.14,0.44,0.82,1], 0.08, 0.48, T_AMB+4, 0, null, false, 'cliffSensor');
        queuePart(meshes.wireCliffInR, chM, [0.14,0.44,0.82,1], 0.08, 0.48, T_AMB+4, 0, null, false, 'cliffSensor');
        queuePart(meshes.wireHeadInL,  chM, [0.11,0.12,0.15,1], 0.08, 0.48, T_AMB+5, 0, null, false, 'headlight');
        queuePart(meshes.wireHeadInR,  chM, [0.11,0.12,0.15,1], 0.08, 0.48, T_AMB+5, 0, null, false, 'headlight');
      }

      // Brushed Anodized Gold 3.0 mm Sheet-Metal Upper Deck (z in [0.0655, 0.0685]) + 3.0 mm Folded Edge Flanges + 2.0 mm Bent Octagonal Tray Walls!
      if (!showInt) {
        // Real 3.0 mm sheet aluminum deck plate (flatBox = true 90° laser-cut sheet corners, zero beveled corner gaps!)
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.015, 0, 0.0670, 0.62, 0.44, 0.0030), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
      } else {
        // In Cutaway mode, keep solid 3.0 mm gold sheet-metal floor under Raspberry Pi 5 & Mast Base (x in [0.092, 0.325]) + rear edge + side rails!
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.015,  0.205, 0.0670, 0.62, 0.030, 0.0030), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.015, -0.205, 0.0670, 0.62, 0.030, 0.0030), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.2085, 0,     0.0670, 0.233, 0.44, 0.0030), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
        queuePart(meshes.flatBox, M.boxAt(mDeck,-0.275,  0,     0.0670, 0.040, 0.44, 0.0030), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
      }
      // 3.0 mm down-bent sheet-metal deck perimeter edge flanges (same 3.0 mm sheet, top flush at z = 0.0655!)
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.015,  0.2185, 0.0595, 0.62, 0.0030, 0.0120), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.015, -0.2185, 0.0595, 0.62, 0.0030, 0.0120), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.3235,  0,     0.0595, 0.0030, 0.44, 0.0120), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck,-0.2935,  0,     0.0595, 0.0030, 0.44, 0.0120), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);

      // ==================== OFF-ROAD ARMOR, CLIFF SENSORS, HEADLIGHTS, GRAB HANDLES & REALISM HARDWARE ====================
      // 1) Front 3.0 mm CNC-Bent Brushed Aluminum Off-Road Skid-Plate (flush under 3.0 mm hull floor z = -0.0635!)
      addPickable('skidPlate', M.m4Pt(mHull, [0.239, 0, -0.044]), 0.085, 2);
      // Flat under-belly 3.0 mm aluminum skid plate (x in [-0.140, +0.202], z in [-0.0665, -0.0635])
      queuePart(meshes.bevBox, M.boxAt(mHull, 0.031, 0, -0.0650, 0.342, 0.312, 0.0030), [1,1,1,1], 0.90, 0.26, T_AMB+1, 0, tex.skidPlate, true, 'skidPlate');
      // Seamless 28° bent 3.0 mm front approach ramp connecting (x=0.200, z=-0.0650) -> (x=0.278, z=-0.0235)
      queuePart(meshes.bevBox, M.boxAt(mHull, 0.239, 0, -0.0443, 0.089, 0.312, 0.0030, 0, -0.49, 0), [1,1,1,1], 0.90, 0.25, T_AMB+1, 0, tex.skidPlate, true, 'skidPlate');
      // Folded horizontal 3.0 mm front stiffening lip along leading edge + bend radius seam bar
      queuePart(meshes.bevBox, M.boxAt(mHull, 0.276, 0, -0.0230, 0.012, 0.312, 0.0030), C_ALU, 0.92, 0.22, T_AMB+1, 0, null, false, 'skidPlate');
      queuePart(meshes.cyl, M.boxAt(mHull, 0.200, 0, -0.0648, 0.0036, 0.0036, 0.312, Math.PI/2, 0, 0), C_ALU, 0.92, 0.22, T_AMB+1, 0, null, false, 'skidPlate');
      // 9× Stainless M4 DIN 7991 countersunk flush mounting bolts along under-belly (-0.0665) & leading flange (-0.0215)
      for (const sY of [-0.120, 0, 0.120]) {
        queuePart(meshes.cyl, M.boxAt(mHull, 0.272, sY, -0.0212, 0.0078, 0.0078, 0.0008), C_STL, 0.96, 0.14, T_AMB+1, 0, null, false, 'skidPlate');
        queuePart(meshes.cyl, M.boxAt(mHull, 0.185, sY, -0.0668, 0.0078, 0.0078, 0.0008), C_STL, 0.96, 0.14, T_AMB+1, 0, null, false, 'skidPlate');
        queuePart(meshes.cyl, M.boxAt(mHull, 0.185, sY, -0.0673, 0.0028, 0.0028, 0.0004), [0.05,0.06,0.08,1], 0.20, 0.78, T_AMB+1, 0, null, false, 'skidPlate');
        queuePart(meshes.cyl, M.boxAt(mHull, -0.115, sY, -0.0668, 0.0078, 0.0078, 0.0008), C_STL, 0.96, 0.14, T_AMB+1, 0, null, false, 'skidPlate');
        queuePart(meshes.cyl, M.boxAt(mHull, -0.115, sY, -0.0673, 0.0028, 0.0028, 0.0004), [0.05,0.06,0.08,1], 0.20, 0.78, T_AMB+1, 0, null, false, 'skidPlate');
      }
      // Left & Right 2.0 mm bent aluminum mounting side brackets bolted flush onto lower 2.0 mm hull walls (|y| = 0.1700)!
      for (const s of [1, -1]) {
        queuePart(meshes.bevBox, M.boxAt(mHull, 0.226, s * 0.1570, -0.044, 0.064, 0.0020, 0.024, 0, -0.49, 0), C_ALU, 0.90, 0.24, T_AMB+1, 0, null, true, 'skidPlate');
        queuePart(meshes.bevBox, M.boxAt(mHull, 0.194, s * 0.1710, -0.052, 0.044, 0.0020, 0.024), C_ALU, 0.90, 0.24, T_AMB+1, 0, null, false, 'skidPlate');
        for (const bxG of [0.180, 0.206]) {
          queuePart(meshes.cyl, M.boxAt(mHull, bxG, s * 0.1724,  -0.052, 0.0090, 0.0090, 0.0008, Math.PI/2, 0, 0), C_ALU, 0.92, 0.20, T_AMB+1, 0, null, false, 'skidPlate');
          queuePart(meshes.cyl, M.boxAt(mHull, bxG, s * 0.17455, -0.052, 0.0070, 0.0070, 0.0035, Math.PI/2, 0, 0), C_STL, 0.96, 0.14, T_AMB+1, 0, null, false, 'skidPlate');
          queuePart(meshes.cyl, M.boxAt(mHull, bxG, s * 0.17635, -0.052, 0.0031, 0.0031, 0.0005, Math.PI/2, 0, 0), [0.05,0.06,0.08,1], 0.20, 0.78, T_AMB+1, 0, null, false, 'skidPlate');
        }
      }

      // 2) 2× Front Downward IR Cliff Sensors (TCRT5000 under front-left & front-right deck overhang + Real Bolted PETG Cradle, Dupont Plug, P-Clips & Routed Harness into Front PG7 Gland!)
      const cfS = sim.sensors && sim.sensors.cliff;
      for (let ci = 0; ci < 2; ci++) {
        const s = ci === 0 ? 1 : -1;
        const cDrop = cfS ? (ci === 0 ? cfS.dropL : cfS.dropR) : false;
        const cyC = s * 0.148;
        addPickable('cliffSensor', M.m4Pt(mDeck, [0.270, cyC, 0.056]), 0.036, 3);
        // Flush 3D-printed dark-grey PETG under-deck mounting cradle (top at z=0.0653 flush against 3.0mm gold deck!) + side mounting flanges & 2× Stainless M2.5 screws!
        queuePart(meshes.bevBox, M.boxAt(mDeck, 0.270, cyC, 0.0632, 0.036, 0.019, 0.0042), [1,1,1,1], 0.06, 0.56, T_AMB+2, 0, tex.petg, true, 'cliffSensor');
        queuePart(meshes.bevBox, M.boxAt(mDeck, 0.270, cyC, 0.0641, 0.014, 0.030, 0.0024), [1,1,1,1], 0.06, 0.56, T_AMB+2, 0, tex.petg, false, 'cliffSensor');
        for (const myS of [-0.0118, 0.0118]) {
          queuePart(meshes.cyl, M.boxAt(mDeck, 0.270, cyC + myS, 0.0626, 0.0056, 0.0056, 0.0008), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false, 'cliffSensor');
          queuePart(meshes.cyl, M.boxAt(mDeck, 0.270, cyC + myS, 0.0615, 0.0042, 0.0042, 0.0018), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false, 'cliffSensor');
        }
        // Royal-blue TCRT5000 PCB (32×14×2.2 mm) + M3 brass PCB retention screw
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.270, cyC, 0.0588, 0.032, 0.014, 0.0022), [1,1,1,1], 0.20, 0.40, T_AMB+4, 0, tex.tcrt5000, true, 'cliffSensor');
        queuePart(meshes.cyl,     M.boxAt(mDeck, 0.270, cyC, 0.0574, 0.0044, 0.0044, 0.0014), C_STL, 0.95, 0.16, T_AMB+3, 0, null, false, 'cliffSensor');
        // Real 3D Blue 3296W 10kΩ sensitivity trimpot + tiny brass adjustment screw slot
        queuePart(meshes.bevBox,  M.boxAt(mDeck, 0.264, cyC + s*0.0025, 0.0558, 0.0072, 0.0062, 0.0042), [0.12,0.40,0.88,1], 0.14, 0.42, T_AMB+4, 0, null, false, 'cliffSensor');
        queuePart(meshes.cyl,     M.boxAt(mDeck, 0.264, cyC + s*0.0025, 0.0535, 0.0030, 0.0030, 0.0008), C_BRS, 0.94, 0.18, T_AMB+4, 0, null, false, 'cliffSensor');
        // Iconic Black Molded TCRT5000 Dual-Diode Optical Housing (10.2×5.8×6.5 mm) + Deep-Blue IR Emitter & Glossy Black Phototransistor!
        queuePart(meshes.bevBox,  M.boxAt(mDeck, 0.281, cyC, 0.0550, 0.0066, 0.0112, 0.0062), [0.07,0.08,0.10,1], 0.12, 0.52, T_AMB+5, 0, null, true, 'cliffSensor');
        queuePart(meshes.cyl,     M.boxAt(mDeck, 0.281, cyC - 0.0028, 0.0512, 0.0046, 0.0046, 0.0040), [0.10,0.24,0.74,1], 0.18, 0.14, T_AMB+5, 0, null, false, 'cliffSensor');
        queuePart(meshes.cyl,     M.boxAt(mDeck, 0.281, cyC + 0.0028, 0.0512, 0.0046, 0.0046, 0.0040), [0.04,0.05,0.07,1], 0.18, 0.14, T_AMB+5, 0, null, false, 'cliffSensor');
        // Green PWR SMD LED + Red/Green DO Trigger SMD LED
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.258, cyC - s*0.0032, 0.0572, 0.0026, 0.0020, 0.0014), pwrOn ? [0.14,0.92,0.46,1] : [0.10,0.16,0.12,1], 0.1, 0.2, null, pwrOn ? 0.90 : 0, null, false, 'cliffSensor');
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.258, cyC + s*0.0032, 0.0572, 0.0026, 0.0020, 0.0014), cDrop ? [1.0,0.16,0.16,1] : [0.14,0.92,0.46,1], 0.1, 0.2, null, pwrOn ? 0.95 : 0, null, false, 'cliffSensor');
        // 4-Pin Right-Angle Gold Header + Black 4-Pin Dupont Female Connector Plug + Colored Wire Tails + Heat-Shrink Strain Boot!
        for (let pi = 0; pi < 4; pi++) {
          const pyP = cyC - 0.00375 + pi * 0.0025;
          queuePart(meshes.flatBox, M.boxAt(mDeck, 0.2535, pyP, 0.0588, 0.0035, 0.0008, 0.0008), C_BRS, 0.94, 0.18, T_AMB+3, 0, null, false, 'cliffSensor');
        }
        queuePart(meshes.bevBox, M.boxAt(mDeck, 0.2492, cyC, 0.0588, 0.0086, 0.0108, 0.0032), [0.08,0.09,0.11,1], 0.14, 0.50, T_AMB+3, 0, null, true, 'cliffSensor');
        // Tiny red/black/blue/yellow Dupont tails entering heat-shrink collar
        const tailCols = [C_RED, C_BLK, [0.16,0.68,0.98,1], [0.96,0.78,0.14,1]];
        for (let ti = 0; ti < 4; ti++) {
          const tyP = cyC - 0.0034 + ti * 0.00225;
          queuePart(meshes.cyl, M.boxAt(mDeck, 0.2442, tyP, 0.0588, 0.0012, 0.0012, 0.0036, 0, Math.PI/2, 0), tailCols[ti], 0.08, 0.48, T_AMB+3, 0, null, false, 'cliffSensor');
        }
        // Black heat-shrink boot + blue sensor-ID sleeve band where 4 leads bundle into the routed 4-core cable
        queuePart(meshes.cyl, M.boxAt(mDeck, 0.2422, cyC, 0.0595, 0.0040, 0.0040, 0.0046, 0, Math.PI/2 + 0.35, 0), [0.06,0.07,0.09,1], 0.10, 0.62, T_AMB+3, 0, null, false, 'cliffSensor');
        queuePart(meshes.cyl, M.boxAt(mDeck, 0.2398, cyC, 0.0612, 0.0032, 0.0032, 0.0032, 0, Math.PI/2 + 0.30, 0), [0.16,0.58,0.96,1], 0.10, 0.45, T_AMB+3, 0, null, false, 'cliffSensor');
        // Under-deck Black Nylon P-Clip Cable Clamp + Stainless M2.5 Screw anchoring cliff cable tightly to deck underside!
        queuePart(meshes.bevBox, M.boxAt(mDeck, 0.2375, s * 0.145, 0.0638, 0.0070, 0.0115, 0.0028), [0.08,0.09,0.11,1], 0.10, 0.56, T_AMB+2, 0, null, false, 'cliffSensor');
        queuePart(meshes.cyl,    M.boxAt(mDeck, 0.2375, s * 0.146, 0.0620, 0.0048, 0.0048, 0.0062, 0, Math.PI/2, 0), [0.08,0.09,0.11,1], 0.10, 0.56, T_AMB+2, 0, null, false, 'cliffSensor');
        queuePart(meshes.cyl,    M.boxAt(mDeck, 0.2375, s * 0.140, 0.0622, 0.0038, 0.0038, 0.0018), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false, 'cliffSensor');
        // Downward IR beam preview when Cliff Alarm triggers or LiDAR beams are visible!
        if (!thermal && pwrOn && (cDrop || viewState.showLidar)) {
          const dRay = cfS ? Math.min(0.45, (ci === 0 ? cfS.leftMm : cfS.rightMm) / 1000) : 0.24;
          const pTop = M.m4Pt(mDeck, [0.281, cyC, 0.049]);
          queuePart(meshes.cyl, M.boxAt(I, pTop[0], pTop[1], pTop[2] - dRay * 0.5, 0.004, 0.004, dRay), cDrop ? [1.0,0.16,0.16,1] : [0.98,0.65,0.12,1], 0.1, 0.2, null, 0.92, null, false);
        }
      }
      // Full Routed 4-Core Shielded Cliff Sensor Cables -> Under-Deck P-Clips -> Front Steel Wall IP67 PG7 Waterproof Cable Glands!
      queuePart(meshes.wireCliffL, mDeck, [0.11,0.13,0.18,1], 0.10, 0.50, T_AMB+3, 0, null, false, 'cliffSensor');
      queuePart(meshes.wireCliffR, mDeck, [0.11,0.13,0.18,1], 0.10, 0.50, T_AMB+3, 0, null, false, 'cliffSensor');

      // 3) 2× Real 1:1 CNC 3W Finned Aluminum LED Headlights + Adjustable Bent-Steel U-Brackets (Through-Bolted to Deck) + Parabolic Reflectors, Cree LEDs, Visors & Routed Power Cables!
      const hlMode = P.hw ? P.hw.headlights : 'auto';
      const hlOn = pwrOn && (hlMode === 'on' || (hlMode === 'auto' && (cfg.weather === 'night' || cfg.weather === 'fog')));
      for (const s of [1, -1]) {
        const hy = s * 0.112;
        addPickable('headlight', M.m4Pt(mDeck, [0.304, hy, 0.039]), 0.036, 3);
        // --- A. Adjustable 2.0 mm CNC Bent-Steel U-Bracket (Yoke Mount) bolted flush under 3.0 mm gold deck (z = 0.0655)! ---
        const brkCol = [0.20, 0.23, 0.28, 1];
        // Horizontal top mounting flange plate (2.0 mm thick, z in [0.0635, 0.0655] flush against deck underside!)
        queuePart(meshes.bevBox, M.boxAt(mDeck, 0.303, hy, 0.0645, 0.016, 0.036, 0.0020), brkCol, 0.84, 0.28, T_AMB+4, 0, null, true, 'headlight');
        // 2× Real M3×10 Stainless DIN 912 Through-Bolts + DIN 125 Washers + DIN 985 Nyloc Nuts + Visible M3 Threads!
        for (const dyB of [-0.0095, 0.0095]) {
          // Top of 3.0 mm gold deck (z = 0.0685): DIN 125 M3 washer + M3 DIN 912 socket-head screw + 2.5 mm hex socket
          queuePart(meshes.cyl,    M.boxAt(mDeck, 0.303, hy + dyB, 0.06875, 0.0070, 0.0070, 0.0005), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false, 'headlight');
          queuePart(meshes.cyl,    M.boxAt(mDeck, 0.303, hy + dyB, 0.07040, 0.0055, 0.0055, 0.0028), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false, 'headlight');
          queuePart(meshes.cyl,    M.boxAt(mDeck, 0.303, hy + dyB, 0.07185, 0.0025, 0.0025, 0.0005), [0.05,0.06,0.08,1], 0.20, 0.78, T_AMB+2, 0, null, false, 'headlight');
          // Underside of 2.0 mm U-bracket flange (z = 0.0635): DIN 125 washer + DIN 985 M3 Nyloc nut + blue collar + M3 thread!
          queuePart(meshes.cyl,    M.boxAt(mDeck, 0.303, hy + dyB, 0.06325, 0.0070, 0.0070, 0.0005), C_ALU, 0.92, 0.20, T_AMB+3, 0, null, false, 'headlight');
          queuePart(meshes.hexNut, M.boxAt(mDeck, 0.303, hy + dyB, 0.06150, 0.0055, 0.0055, 0.0030), C_STL, 0.95, 0.16, T_AMB+3, 0, null, false, 'headlight');
          queuePart(meshes.cyl,    M.boxAt(mDeck, 0.303, hy + dyB, 0.05960, 0.0046, 0.0046, 0.0008), [0.12,0.44,0.88,1], 0.12, 0.45, T_AMB+3, 0, null, false, 'headlight');
          queuePart(meshes.cyl,    M.boxAt(mDeck, 0.303, hy + dyB, 0.06350, 0.0030, 0.0030, 0.0102), C_STL, 0.92, 0.20, T_AMB+3, 0, tex.threadM8, false, 'headlight');
        }
        // Left & Right 2.0 mm bent vertical yoke arms + 90° bend fillets + circular pivot eyelets + M4 DIN 912 clamping bolts!
        for (const side of [1, -1]) {
          const yArm = hy + side * 0.0165;
          queuePart(meshes.cyl,    M.boxAt(mDeck, 0.303, yArm, 0.0642, 0.0026, 0.0026, 0.0125, 0, Math.PI/2, 0), brkCol, 0.84, 0.28, T_AMB+4, 0, null, false, 'headlight');
          queuePart(meshes.bevBox, M.boxAt(mDeck, 0.303, yArm, 0.0510, 0.0115, 0.0020, 0.0252), brkCol, 0.84, 0.28, T_AMB+5, 0, null, true, 'headlight');
          queuePart(meshes.cyl,    M.boxAt(mDeck, 0.303, yArm, 0.0385, 0.0115, 0.0115, 0.0020, Math.PI/2, 0, 0), brkCol, 0.84, 0.28, T_AMB+5, 0, null, true, 'headlight');
          queuePart(meshes.cyl,    M.boxAt(mDeck, 0.303, hy + side * 0.0138, 0.0385, 0.0086, 0.0086, 0.0034, Math.PI/2, 0, 0), [0.10,0.11,0.14,1], 0.35, 0.48, T_AMB+6, 0, null, false, 'headlight');
          // Outer M4 DIN 125 washer + M4 DIN 912 socket-head clamping bolt + 3.0 mm hex socket flush on yArm outer face (0.0175)!
          queuePart(meshes.cyl,    M.boxAt(mDeck, 0.303, hy + side * 0.0179, 0.0385, 0.0090, 0.0090, 0.0008, Math.PI/2, 0, 0), C_ALU, 0.92, 0.20, T_AMB+5, 0, null, false, 'headlight');
          queuePart(meshes.cyl,    M.boxAt(mDeck, 0.303, hy + side * 0.0199, 0.0385, 0.0070, 0.0070, 0.0032, Math.PI/2, 0, 0), C_STL, 0.96, 0.14, T_AMB+5, 0, null, false, 'headlight');
          queuePart(meshes.cyl,    M.boxAt(mDeck, 0.303, hy + side * 0.0216, 0.0385, 0.0031, 0.0031, 0.0005, Math.PI/2, 0, 0), [0.05,0.06,0.08,1], 0.20, 0.78, T_AMB+5, 0, null, false, 'headlight');
        }
        // --- B. Machined 4-Fin Anodized Aluminum 3W LED Spotlight Housing (pitched down 6° to illuminate path ahead!) ---
        const hlM = M.m4Mul(M.m4Mul(mDeck, M.m4Trans(0.304, hy, 0.0385)), M.m4RotY(0.105));
        const hlT = T_AMB + (hlOn ? 22 : 4);
        // 4-fin CNC matte-black anodized aluminum barrel body (Ø27×32 mm)
        queuePart(meshes.headlightBody,      M.boxAt(hlM,  0.0000, 0, 0, 0.0270, 0.0270, 0.0320, 0, Math.PI/2, 0), [0.11,0.13,0.16,1], 0.76, 0.28, hlT, 0, null, true, 'headlight');
        // Machined silver-anodized retaining bezel ring + thin black O-ring seam
        queuePart(meshes.headlightBezel,     M.boxAt(hlM,  0.0156, 0, 0, 0.0268, 0.0268, 0.0052, 0, Math.PI/2, 0), C_ALU, 0.94, 0.16, hlT, 0, null, false, 'headlight');
        // Curved top anodized aluminum anti-glare eyebrow visor (blocks stray upward glare into C270 camera & RPLIDAR!)
        queuePart(meshes.headlightVisor,     M.boxAt(hlM,  0.0145, 0, 0, 0.0095, 0.0272, 0.0272), [0.12,0.14,0.18,1], 0.78, 0.26, hlT-2, 0, null, true, 'headlight');
        // Deep mirror-chrome parabolic reflector cup inside recessed front optics head
        queuePart(meshes.headlightReflector, M.boxAt(hlM,  0.0110, 0, 0, 0.0218, 0.0218, 0.0112, 0, Math.PI/2, 0), hlOn ? [1.0,0.99,0.92,1] : [0.92,0.95,0.99,1], 0.98, 0.06, hlT+4, hlOn ? 0.58 : 0.0, null, false, 'headlight');
        // Real Cree XP-G 3535 SMD LED Emitter at focal point (white ceramic star MCPCB + warm yellow-gold phosphor dome -> blazes 6000K white when ON!)
        queuePart(meshes.flatBox, M.boxAt(hlM, 0.0066, 0, 0, 0.0012, 0.0068, 0.0068), C_WHT, 0.10, 0.30, hlT+8, hlOn ? 0.65 : 0.0, null, false, 'headlight');
        queuePart(meshes.bevBox,  M.boxAt(hlM, 0.0076, 0, 0, 0.0018, 0.0040, 0.0040), hlOn ? [1.0,0.99,0.92,1] : [0.98,0.74,0.14,1], 0.12, 0.12, hlT+12, hlOn ? 1.0 : 0.08, null, false, 'headlight');
        // Rear waterproof IP67 tail-cap hex nut + tapered black rubber strain-relief cable boot
        queuePart(meshes.hexNut, M.boxAt(hlM, -0.0172, 0, 0, 0.0086, 0.0086, 0.0030, 0, Math.PI/2, 0), [0.15,0.17,0.21,1], 0.72, 0.30, hlT-2, 0, null, false, 'headlight');
        queuePart(meshes.cyl,    M.boxAt(hlM, -0.0205, 0, 0, 0.0052, 0.0052, 0.0050, 0, Math.PI/2, 0), [0.06,0.07,0.09,1], 0.08, 0.72, T_AMB+4, 0, null, false, 'headlight');
        // 2× Under-deck Black Nylon P-Clip Cable Clamps + Stainless M2.5 Screws routing headlight cable cleanly to front PG7 bulkhead gland!
        for (const [cxP, cyP] of [[0.262, s * 0.116], [0.244, s * 0.123]]) {
          queuePart(meshes.bevBox, M.boxAt(mDeck, cxP, cyP, 0.0638, 0.0068, 0.0110, 0.0026), [0.08,0.09,0.11,1], 0.10, 0.56, T_AMB+2, 0, null, false, 'headlight');
          queuePart(meshes.cyl,    M.boxAt(mDeck, cxP, cyP, 0.0618, 0.0046, 0.0046, 0.0058, 0, Math.PI/2, 0), [0.08,0.09,0.11,1], 0.10, 0.56, T_AMB+2, 0, null, false, 'headlight');
          queuePart(meshes.cyl,    M.boxAt(mDeck, cxP, cyP - s * 0.0048, 0.0622, 0.0038, 0.0038, 0.0018), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false, 'headlight');
        }
      }
      // Routed 20 AWG Black Silicone Headlight Power Cables -> Under-Deck P-Clips -> Front Steel Wall IP67 PG7 Waterproof Cable Glands!
      queuePart(meshes.wireHeadL, mDeck, [0.08,0.09,0.11,1], 0.10, 0.54, T_AMB+4, 0, null, false, 'headlight');
      queuePart(meshes.wireHeadR, mDeck, [0.08,0.09,0.11,1], 0.10, 0.54, T_AMB+4, 0, null, false, 'headlight');

      // 4) 4× Sleek Molded L-Channel EPDM Rubber Edge Corner Guards (smooth rounded corner radius + M3 retaining screws — ZERO clunky cubes!) + Rear Carrying Grab Handle + 12× M4 Deck Bolts!
      for (const [cxB, cyB, rzB] of [[0.325, 0.220, 0],[0.325, -0.220, -Math.PI/2],[-0.295, -0.220, Math.PI],[-0.295, 0.220, Math.PI/2]]) {
        const cgM = M.m4Mul(M.m4Mul(mDeck, M.m4Trans(cxB, cyB, 0.0615)), M.m4RotZ(rzB));
        queuePart(meshes.cornerGuard, M.boxAt(cgM, 0, 0, 0, 1, 1, 0.0170), [0.07,0.08,0.10,1], 0.06, 0.82, T_AMB+1, 0, null, true);
        // 2× Stainless M3 button-head retaining screws securing both slim rubber wings onto the bent gold sheet-metal flanges
        queuePart(meshes.cyl, M.boxAt(cgM,  0.0036, -0.0165, -0.0012, 0.0044, 0.0044, 0.0012, 0, Math.PI/2, 0), C_STL, 0.95, 0.16, T_AMB+1, 0, null, false);
        queuePart(meshes.cyl, M.boxAt(cgM, -0.0165,  0.0036, -0.0012, 0.0044, 0.0044, 0.0012, Math.PI/2, 0, 0), C_STL, 0.95, 0.16, T_AMB+1, 0, null, false);
      }
      // Heavy-duty black anodized rear carrying grab handle (flush on 2.0 mm rear gold wall x = -0.2660, inner nuts at -0.2640!)
      queuePart(meshes.cyl, M.boxAt(mDeck, -0.312, 0, 0.098, 0.011, 0.011, 0.19, Math.PI/2, 0, 0), [0.11,0.12,0.15,1], 0.72, 0.30, T_AMB+1, 0, null, true);
      for (const hy of [-0.088, 0.088]) {
        queuePart(meshes.bevBox, M.boxAt(mDeck, -0.290, hy, 0.098, 0.044, 0.014, 0.012), [0.11,0.12,0.15,1], 0.72, 0.30, T_AMB+1, 0, null, false);
        queuePart(meshes.bevBox, M.boxAt(mDeck, -0.2680, hy, 0.098, 0.0040, 0.024, 0.024), [0.12,0.14,0.18,1], 0.75, 0.28, T_AMB+1, 0, null, false);
        for (const hzB of [0.106, 0.090]) {
          queuePart(meshes.cyl,    M.boxAt(mDeck, -0.2704, hy, hzB, 0.0086, 0.0086, 0.0008, 0, Math.PI/2, 0), C_ALU, 0.92, 0.20, T_AMB+1, 0, null, false);
          queuePart(meshes.hexNut, M.boxAt(mDeck, -0.2724, hy, hzB, 0.0068, 0.0068, 0.0032, 0, Math.PI/2, 0), C_STL, 0.96, 0.14, T_AMB+1, 0, null, false);
          queuePart(meshes.cyl,    M.boxAt(mDeck, -0.2650, hy, hzB, 0.0040, 0.0040, 0.0096, 0, Math.PI/2, 0), C_STL, 0.92, 0.20, T_AMB+1, 0, tex.threadM8, false);
          queuePart(meshes.hexNut, M.boxAt(mDeck, -0.2621, hy, hzB, 0.0068, 0.0068, 0.0036, 0, Math.PI/2, 0), C_STL, 0.95, 0.15, T_AMB+1, 0, null, false);
        }
      }
      // 12× True-Scale Stainless M4×12 DIN 912 Deck Bolts (Top: DIN 125 Washer + Socket Head + 3mm Hex | Bottom: 2.0mm Gusset + Washer + DIN 985 Nyloc + Thread!)
      for (const bxM of [-0.24, -0.13, -0.02, 0.09, 0.20, 0.29]) {
        const hasGusset = bxM <= 0.22;
        const zBot = hasGusset ? 0.0635 : 0.0655;
        for (const s of [1, -1]) {
          // Top of 3.0 mm gold deck (z = 0.0685): DIN 125 M4 washer + DIN 912 socket head + 3.0 mm hex recess
          queuePart(meshes.cyl, M.boxAt(mDeck, bxM, s * 0.208, 0.06890, 0.0090, 0.0090, 0.0008), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false);
          queuePart(meshes.cyl, M.boxAt(mDeck, bxM, s * 0.208, 0.07105, 0.0070, 0.0070, 0.0035), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false);
          queuePart(meshes.cyl, M.boxAt(mDeck, bxM, s * 0.208, 0.07285, 0.0031, 0.0031, 0.0005), [0.05,0.06,0.08,1], 0.20, 0.78, T_AMB+2, 0, null, false);
          // Underneath 3.0 mm gold deck (z = 0.0655): 2.0 mm aluminum support tab + M4 threaded shank + DIN 125 washer + DIN 985 Nyloc nut!
          if (hasGusset) {
            queuePart(meshes.bevBox, M.boxAt(mDeck, bxM, s * 0.190, 0.0645, 0.014, 0.042, 0.0020), C_ALU, 0.88, 0.24, T_AMB+2, 0, null, false);
          }
          queuePart(meshes.cyl,    M.boxAt(mDeck, bxM, s * 0.208, zBot - 0.0012, 0.0040, 0.0040, 0.0120), C_STL, 0.92, 0.20, T_AMB+2, 0, tex.threadM8, false);
          queuePart(meshes.cyl,    M.boxAt(mDeck, bxM, s * 0.208, zBot - 0.0004, 0.0090, 0.0090, 0.0008), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false);
          queuePart(meshes.hexNut, M.boxAt(mDeck, bxM, s * 0.208, zBot - 0.0027, 0.0070, 0.0070, 0.0038), C_STL, 0.95, 0.15, T_AMB+2, 0, null, false);
          queuePart(meshes.cyl,    M.boxAt(mDeck, bxM, s * 0.208, zBot - 0.0051, 0.0058, 0.0058, 0.0010), [0.12,0.44,0.88,1], 0.12, 0.45, T_AMB+2, 0, null, false);
        }
      }

      // Live Addressable WS2812B Status LED Strips in Aluminum Diffuser Channels (Front + Rear: Turn Signals, Brake, Status!)
      const ledBlink = Math.sin(sim.simTime * 11.0) > 0;
      const ledBreath = 0.55 + 0.35 * Math.sin(sim.simTime * 2.6);
      const hasAlert = P.faults.fuseBlown || P.faults.lidarFault || estopOn || sim.tipped || (sim.sensors && !sim.sensors.ds18b20.coldChainOk);
      const turnL = pwrOn && (P.input.steer > 0.15 || sim.vyaw > 0.35);
      const turnR = pwrOn && (P.input.steer < -0.15 || sim.vyaw < -0.35);
      const isBraking = pwrOn && (P.input.brake || (P.input.throttle < -0.05 && sim.vFwd > 0.08));
      // Front 10-segment WS2812B bar on front sheet-metal lip (x=0.326, z=0.059) — goes DARK when Main Power OFF!
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.3258, 0, 0.059, 0.003, 0.33, 0.008), [0.12,0.14,0.17,1], 0.7, 0.3, T_AMB+2, 0, null, false);
      for (let li = 0; li < 10; li++) {
        const ly = -0.145 + li * 0.0322;
        let lc = pwrOn ? [0.10 * ledBreath, 0.76 * ledBreath, 1.0 * ledBreath, 1] : [0.06, 0.07, 0.09, 1], le = pwrOn ? 0.85 : 0.0;
        if (pwrOn && chgOn) { lc = [0.10 * ledBreath, 0.94 * ledBreath, 0.38 * ledBreath, 1]; le = 0.90; }
        else if (pwrOn && hasAlert) { lc = ledBlink ? [1.0, 0.12, 0.12, 1] : [0.22, 0.04, 0.04, 1]; le = ledBlink ? 1.0 : 0.2; }
        else if (pwrOn && sim.cleared) { lc = [0.12, 0.96, 0.45, 1]; le = 0.95; }
        else if (turnL && li >= 7) { lc = ledBlink ? [1.0, 0.68, 0.05, 1] : [0.25, 0.16, 0.02, 1]; le = ledBlink ? 1.0 : 0.15; }
        else if (turnR && li <= 2) { lc = ledBlink ? [1.0, 0.68, 0.05, 1] : [0.25, 0.16, 0.02, 1]; le = ledBlink ? 1.0 : 0.15; }
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.3275, ly, 0.059, 0.0015, 0.026, 0.0055), lc, 0.1, 0.2, null, le, null, false);
      }
      // Rear 8-segment WS2812B Brake + Turn Tail-Light bar (x=-0.296, z=0.059)
      queuePart(meshes.flatBox, M.boxAt(mDeck, -0.2958, 0, 0.059, 0.003, 0.28, 0.008), [0.12,0.14,0.17,1], 0.7, 0.3, T_AMB+2, 0, null, false);
      for (let li = 0; li < 8; li++) {
        const ly = -0.115 + li * 0.0328;
        let lc = !pwrOn ? [0.07, 0.06, 0.07, 1] : (isBraking ? [1.0, 0.08, 0.08, 1] : [0.45, 0.06, 0.06, 1]), le = !pwrOn ? 0.0 : (isBraking ? 1.0 : 0.45);
        if (pwrOn && hasAlert) { lc = ledBlink ? [1.0, 0.12, 0.12, 1] : [0.18, 0.03, 0.03, 1]; le = ledBlink ? 1.0 : 0.15; }
        else if (turnL && li >= 6) { lc = ledBlink ? [1.0, 0.68, 0.05, 1] : [0.22, 0.14, 0.02, 1]; le = ledBlink ? 1.0 : 0.15; }
        else if (turnR && li <= 1) { lc = ledBlink ? [1.0, 0.68, 0.05, 1] : [0.22, 0.14, 0.02, 1]; le = ledBlink ? 1.0 : 0.15; }
        queuePart(meshes.flatBox, M.boxAt(mDeck, -0.2975, ly, 0.059, 0.0015, 0.026, 0.0055), lc, 0.1, 0.2, null, le, null, false);
      }

      // 2.0 mm Bent Anodized Gold Sheet-Metal Octagonal Tray Walls — ONE UNIFIED FLUSH HEIGHT (z in [0.0685, 0.1345]) + Watertight 90°/45° Corners + 2.0 mm Folded 7 mm Stiffening Hems!
      // Continuous single-piece 2.0 mm Left & Right side walls (|y| in [0.1930, 0.1950], z in [0.0685, 0.1345])
      queuePart(meshes.flatBox, M.boxAt(mDeck, -0.0535,  0.1940, 0.1015, 0.4250, 0.0020, 0.0660), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck, -0.0535, -0.1940, 0.1015, 0.4250, 0.0020, 0.0660), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
      // Continuous folded 2.0 mm × 7 mm top inward stiffening hem along entire Left & Right side walls (z in [0.1325, 0.1345]!)
      queuePart(meshes.flatBox, M.boxAt(mDeck, -0.0535,  0.1905, 0.1335, 0.4250, 0.0080, 0.0020), [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck, -0.0535, -0.1905, 0.1335, 0.4250, 0.0080, 0.0020), [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain);
      // Side branding decal flush on 2.0 mm gold side wall outer face (|y| = 0.1950)
      queuePart(meshes.flatBox, M.boxAt(mDeck, -0.085,  0.1956, 0.1015, 0.33, 0.0012, 0.056), [1,1,1,1], 0.10, 0.54, T_AMB+2, 0, tex.trayLabel, false);
      queuePart(meshes.flatBox, M.boxAt(mDeck, -0.085, -0.1956, 0.1015, 0.33, 0.0012, 0.056), [1,1,1,1], 0.10, 0.54, T_AMB+2, 0, tex.trayLabel, false);
      // Watertight 2.0 mm Rear Gold Wall (x in [-0.2660, -0.2640], y in [-0.1950, +0.1950]) + 2.0 mm top hem + corner seams!
      queuePart(meshes.flatBox, M.boxAt(mDeck, -0.2650, 0, 0.1015, 0.0020, 0.3900, 0.0660), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck, -0.2615, 0, 0.1335, 0.0080, 0.3880, 0.0020), [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain);
      queuePart(meshes.cyl, M.boxAt(mDeck, -0.2650,  0.1940, 0.1015, 0.0026, 0.0026, 0.0660), [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain, false);
      queuePart(meshes.cyl, M.boxAt(mDeck, -0.2650, -0.1940, 0.1015, 0.0026, 0.0026, 0.0660), [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain, false);
      // Front straight 2.0 mm nose wall (x in [0.2270, 0.2290], y in [-0.126, +0.126]) + 2.0 mm top flange
      queuePart(meshes.flatBox, M.boxAt(mDeck,  0.2280, 0, 0.1015, 0.0020, 0.2520, 0.0660), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck,  0.2245, 0, 0.1335, 0.0080, 0.2520, 0.0020), [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain);
      // True-Scale Stainless M5×10 Structural Nose Bolts + DIN 125 Washers + Visible M5 Thread + Inner DIN 985 Nyloc Nuts!
      for (const ny of [0.042, -0.042]) {
        queuePart(meshes.cyl,    M.boxAt(mDeck, 0.22950, ny, 0.098, 0.0100, 0.0100, 0.0010, 0, Math.PI/2, 0), C_ALU, 0.92, 0.20, T_AMB+2);
        queuePart(meshes.hexNut, M.boxAt(mDeck, 0.23175, ny, 0.098, 0.0080, 0.0080, 0.0035, 0, Math.PI/2, 0), C_STL, 0.96, 0.14, T_AMB+2);
        queuePart(meshes.cyl,    M.boxAt(mDeck, 0.22550, ny, 0.098, 0.0050, 0.0050, 0.0100, 0, Math.PI/2, 0), C_STL, 0.92, 0.20, T_AMB+2, 0, tex.threadM8, false);
        queuePart(meshes.cyl,    M.boxAt(mDeck, 0.22650, ny, 0.098, 0.0100, 0.0100, 0.0010, 0, Math.PI/2, 0), C_ALU, 0.92, 0.20, T_AMB+2);
        queuePart(meshes.hexNut, M.boxAt(mDeck, 0.22390, ny, 0.098, 0.0080, 0.0080, 0.0042, 0, Math.PI/2, 0), C_STL, 0.95, 0.15, T_AMB+2);
        queuePart(meshes.cyl,    M.boxAt(mDeck, 0.22130, ny, 0.098, 0.0068, 0.0068, 0.0010, 0, Math.PI/2, 0), [0.12,0.44,0.88,1], 0.12, 0.45, T_AMB+2);
      }
      // Exact 2.0 mm 45° Chamfer Walls seamlessly connecting (0.159, ±0.194) -> (0.228, ±0.125) + 2.0 mm folded top flanges!
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.1935,  0.1595, 0.1015, 0.100, 0.0020, 0.0660, 0, 0, -Math.PI/4), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.1935, -0.1595, 0.1015, 0.100, 0.0020, 0.0660, 0, 0,  Math.PI/4), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.1910,  0.1570, 0.1335, 0.096, 0.0080, 0.0020, 0, 0, -Math.PI/4), [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.1910, -0.1570, 0.1335, 0.096, 0.0080, 0.0020, 0, 0,  Math.PI/4), [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain);
      // CNC Brushed Aluminum 2.0 mm Bent 135° Corner Gusset Plates flush on 2.0 mm walls (total stack = 4.0 mm) + M4 DIN Bolts, Washers, Threads & Nyloc Nuts!
      for (const s of [1, -1]) {
        // Straight outer wing (|y| in [0.1950, 0.1970]) + bend radius seam + 45° chamfer wing!
        queuePart(meshes.bevBox, M.boxAt(mDeck, 0.145, s * 0.1960, 0.1005, 0.028, 0.0020, 0.060), C_ALU, 0.94, 0.18, T_AMB+2);
        queuePart(meshes.cyl,    M.boxAt(mDeck, 0.159, s * 0.1955, 0.1005, 0.0032, 0.0032, 0.060), C_ALU, 0.94, 0.18, T_AMB+2);
        queuePart(meshes.bevBox, M.boxAt(mDeck, 0.1690, s * 0.1855, 0.1005, 0.028, 0.0020, 0.060, 0, 0, s * -Math.PI/4), C_ALU, 0.94, 0.18, T_AMB+2);
        for (const bz of [0.118, 0.084]) {
          // 4× M4×10 hex bolts + DIN 125 washers + M4 thread + inner DIN 985 Nyloc nuts flush on |y| = 0.1970 / 0.1930!
          for (const bxG of [0.139, 0.151]) {
            queuePart(meshes.cyl,    M.boxAt(mDeck, bxG, s * 0.1974, bz, 0.0090, 0.0090, 0.0008, Math.PI/2, 0, 0), C_ALU, 0.92, 0.20, T_AMB+2);
            queuePart(meshes.hexNut, M.boxAt(mDeck, bxG, s * 0.1993, bz, 0.0070, 0.0070, 0.0030, Math.PI/2, 0, 0), C_STL, 0.96, 0.14, T_AMB+2);
            queuePart(meshes.cyl,    M.boxAt(mDeck, bxG, s * 0.1935, bz, 0.0040, 0.0040, 0.0096, Math.PI/2, 0, 0), C_STL, 0.92, 0.20, T_AMB+2, 0, tex.threadM8, false);
            queuePart(meshes.hexNut, M.boxAt(mDeck, bxG, s * 0.1912, bz, 0.0070, 0.0070, 0.0036, Math.PI/2, 0, 0), C_STL, 0.95, 0.15, T_AMB+2);
            queuePart(meshes.cyl,    M.boxAt(mDeck, bxG, s * 0.1889, bz, 0.0056, 0.0056, 0.0010, Math.PI/2, 0, 0), [0.12,0.44,0.88,1], 0.12, 0.45, T_AMB+2);
          }
          // 4× M4×10 hex bolts + DIN 125 washers + M4 thread + inner DIN 985 Nyloc nuts on 45° chamfer wing!
          const k45 = 0.7071;
          for (const [cxG, cyG] of [[0.1660, s * 0.1885], [0.1740, s * 0.1805]]) {
            queuePart(meshes.cyl,    M.boxAt(mDeck, cxG + 0.0014*k45, cyG + s*0.0014*k45, bz, 0.0090, 0.0090, 0.0008, Math.PI/2, 0, s * -Math.PI/4), C_ALU, 0.92, 0.20, T_AMB+2);
            queuePart(meshes.hexNut, M.boxAt(mDeck, cxG + 0.0033*k45, cyG + s*0.0033*k45, bz, 0.0070, 0.0070, 0.0030, Math.PI/2, 0, s * -Math.PI/4), C_STL, 0.96, 0.14, T_AMB+2);
            queuePart(meshes.cyl,    M.boxAt(mDeck, cxG - 0.0022*k45, cyG - s*0.0022*k45, bz, 0.0040, 0.0040, 0.0096, Math.PI/2, 0, s * -Math.PI/4), C_STL, 0.92, 0.20, T_AMB+2, 0, tex.threadM8, false);
            queuePart(meshes.hexNut, M.boxAt(mDeck, cxG - 0.0048*k45, cyG - s*0.0048*k45, bz, 0.0070, 0.0070, 0.0036, Math.PI/2, 0, s * -Math.PI/4), C_STL, 0.95, 0.15, T_AMB+2);
          }
        }
        // Internal black nylon P-clamp harness clips cleanly anchoring the braided silicone loops inside the 45° chamfer bay!
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.162, s * 0.146, 0.0705, 0.012, 0.012, 0.004), [0.09,0.10,0.12,1], 0.10, 0.60, T_AMB+2, 0, null, false);
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.162, s * 0.146, 0.0910, 0.004, 0.014, 0.022), [0.07,0.08,0.10,1], 0.10, 0.56, T_AMB+2, 0, null, false);
      }
      // REAL 2.0 mm Bent Anodized Gold Interior Partition Bulkheads (Separates 14L Cold Box from RPi 5 & Mast Bay!)
      // 1) Transverse main 2.0 mm bulkhead at x = +0.094 with 2.0 mm folded top mounting flange + twin side cable-pass notches + RPi 5 airflow slots!
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.094, 0, 0.1015, 0.0020, 0.308, 0.0660), [1,1,1,1], 0.86, 0.24, T_AMB+3, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.0975, 0, 0.1335, 0.0080, 0.308, 0.0020), [1,1,1,1], 0.88, 0.22, T_AMB+3, 0, tex.goldGrain);
      for (let vi = 0; vi < 5; vi++) {
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.0958, 0.042 + vi * 0.015, 0.104, 0.0014, 0.007, 0.036), [0.03,0.04,0.05,1], 0.1, 0.9, sim.temp.rpi*0.6, 0, null, false);
      }
      // Radiant Crinkled-Foil Aluminum Thermal Heat Shield with 3.5 mm Air Gap on 4× White Nylon M3 Spacers (toggleable in Cold-Chain 6h Test!)
      if (!P.lab || P.lab.cold.shieldOn) {
        addPickable('heatShield', M.m4Pt(mDeck, [0.099, 0.086, 0.102]), 0.036, 2);
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.0990, 0.086, 0.102, 0.0016, 0.124, 0.052), [1,1,1,1], 0.94, 0.16, sim.temp.rpi*0.55, 0, tex.foil, false, 'heatShield');
        for (const [hyS, hzS] of [[0.030,0.081],[0.142,0.081],[0.030,0.123],[0.142,0.123]]) {
          queuePart(meshes.cyl, M.boxAt(mDeck, 0.0968, hyS, hzS, 0.005, 0.005, 0.0035, 0, Math.PI/2, 0), C_WHT, 0.06, 0.50, T_AMB+4, 0, null, false, 'heatShield');
          queuePart(meshes.cyl, M.boxAt(mDeck, 0.1004, hyS, hzS, 0.004, 0.004, 0.0014, 0, Math.PI/2, 0), C_STL, 0.95, 0.16, T_AMB+4, 0, null, false, 'heatShield');
        }
      }
      // 7-hole laser-cut circular speaker grille pattern flush on front-right 45° gold chamfer wall (sound exit for Ø40mm 3W speaker!)
      for (const [dx, dz] of [[0,0],[0.012,0],[-0.012,0],[0.006,0.010],[-0.006,0.010],[0.006,-0.010],[-0.006,-0.010]]) {
        queuePart(meshes.cyl, M.boxAt(mDeck, 0.1935 + dx*0.707, -0.1595 + dx*0.707, 0.100 + dz, 0.0045, 0.0045, 0.0045, Math.PI/2, 0, Math.PI/4), [0.03,0.04,0.05,1], 0.1, 0.9, T_AMB+3, 0, null, false, 'audio');
      }
      // Ø40 mm 3W Round Speaker + Purple MAX98357A I2S Amp PCB inside front-right gold bay + IRF520 Lock MOSFET PCB!
      addPickable('audio', M.m4Pt(mDeck, [0.186, -0.122, 0.094]), 0.040, 2);
      queuePart(meshes.cyl, M.boxAt(mDeck, 0.186, -0.124, 0.094, 0.040, 0.040, 0.010, Math.PI/2, 0, 0.78), [0.09,0.10,0.12,1], 0.22, 0.45, T_AMB+6, 0, null, true, 'audio');
      queuePart(meshes.cyl, M.boxAt(mDeck, 0.180, -0.118, 0.094, 0.018, 0.018, 0.012, Math.PI/2, 0, 0.78), C_STL, 0.92, 0.20, T_AMB+6, 0, null, false, 'audio');
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.158, -0.132, 0.074, 0.019, 0.018, 0.0028), [0.36,0.16,0.68,1], 0.20, 0.42, T_AMB+8, 0, null, true, 'audio');
      queuePart(meshes.bevBox, M.boxAt(mDeck, 0.158, -0.125, 0.078, 0.009, 0.005, 0.006), [0.10,0.62,0.28,1], 0.12, 0.45, T_AMB+8, 0, null, false, 'audio');
      queuePart(meshes.wireSpkI2s, mDeck, [0.18,0.64,0.96,1], 0.08, 0.48, T_AMB+5, 0, null, false, 'audio');
      // Blue IRF520 MOSFET Driver PCB (24 × 24 mm) on gold shelf driving 12V LY-03 Medical Box Solenoid Lock!
      const lockUnlocked = sim.sensors && sim.sensors.medLock && !sim.sensors.medLock.locked;
      addPickable('medlock', M.m4Pt(mDeck, [0.114, -0.095, 0.076]), 0.032, 2);
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.114, -0.095, 0.074, 0.024, 0.024, 0.0028), [0.10,0.34,0.82,1], 0.20, 0.42, T_AMB+6, 0, null, true, 'medlock');
      queuePart(meshes.bevBox, M.boxAt(mDeck, 0.114, -0.088, 0.079, 0.014, 0.007, 0.008), [0.10,0.62,0.28,1], 0.12, 0.45, T_AMB+6, 0, null, false, 'medlock');
      queuePart(meshes.bevBox, M.boxAt(mDeck, 0.114, -0.100, 0.081, 0.010, 0.004, 0.010), C_BLK, 0.16, 0.44, T_AMB+8, 0, null, false, 'medlock');
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.106, -0.095, 0.076, 0.0035, 0.0035, 0.002), lockUnlocked ? [1.0,0.22,0.18,1] : [0.14,0.96,0.48,1], 0.1, 0.2, T_AMB+6, 0.95, null, false, 'medlock');
      queuePart(meshes.wireLockPwr, mBox, [0.88,0.18,0.18,1], 0.08, 0.46, T_AMB+4, 0, null, false, 'medlock');

      // ==================== SIDE POCKET UPGRADES (LEFT & RIGHT OF 14L MEDICAL BOX!) ====================
      // 1) Neat Side Slotted PVC/PETG Cable Ducts (26 × 22 × 344 mm) with Removable Snap-On Covers (lift on mPlates during Explode!)
      for (const s of [1, -1]) {
        const dy = s * 0.176;
        addPickable('cableDuct', M.m4Pt(mDeck, [-0.140, dy, 0.082]), 0.052, 2);
        // Duct floor + outer solid wall against gold tray + slotted inner comb teeth + end caps
        queuePart(meshes.flatBox, M.boxAt(mDeck, -0.086, dy, 0.070, 0.344, 0.026, 0.0024), [0.11,0.13,0.16,1], 0.10, 0.54, T_AMB+2, 0, null, false, 'cableDuct');
        queuePart(meshes.flatBox, M.boxAt(mDeck, -0.086, s*0.188, 0.080, 0.344, 0.0024, 0.021), [0.12,0.14,0.18,1], 0.10, 0.54, T_AMB+2, 0, null, false, 'cableDuct');
        for (let ci = 0; ci < 9; ci++) {
          const cx = -0.242 + ci * 0.038;
          queuePart(meshes.flatBox, M.boxAt(mDeck, cx, s*0.164, 0.080, 0.026, 0.0024, 0.021), [0.12,0.14,0.18,1], 0.10, 0.54, T_AMB+2, 0, null, false, 'cableDuct');
        }
        for (const ex of [-0.257, 0.085]) {
          queuePart(meshes.flatBox, M.boxAt(mDeck, ex, dy, 0.080, 0.003, 0.026, 0.021), [0.08,0.09,0.11,1], 0.10, 0.60, T_AMB+2, 0, null, false, 'cableDuct');
        }
        // Removable molded snap-on duct cover (splits cleanly around front silicone harness portal x in [0.016, 0.056]!)
        queuePart(meshes.bevBox, M.boxAt(mPlates, -0.121, dy, 0.0915, 0.274, 0.028, 0.0030), [1,1,1,1], 0.12, 0.48, T_AMB+2, 0, tex.cableDuct, true, 'cableDuct');
        queuePart(meshes.bevBox, M.boxAt(mPlates,  0.071, dy, 0.0915, 0.030, 0.028, 0.0030), [1,1,1,1], 0.12, 0.48, T_AMB+2, 0, tex.cableDuct, false, 'cableDuct');
        // Rubber cable exit portal collar around front silicone loops
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.017, dy, 0.091, 0.004, 0.027, 0.004), [0.06,0.07,0.09,1], 0.06, 0.80, T_AMB+2, 0, null, false, 'cableDuct');
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.055, dy, 0.091, 0.004, 0.027, 0.004), [0.06,0.07,0.09,1], 0.06, 0.80, T_AMB+2, 0, null, false, 'cableDuct');
      }

      // 2) REAL 1:1 COPLANAR BOLTED BRUSHED-GOLD 2.0 mm CNC SIDE POCKET COVERS (z = 0.1360 — 100% FLUSH WITH RPi 5 COVERS!)
      //    + Real Physical Through-Cut Ventilation Slot Strips with Under-Mounted Black Dust-Filter Mesh Screens (Rear + Front Heat-Relief Zones!)
      //    + 4 Off-The-Shelf Buyable Panel-Mount Service Components with Threaded Barrels & Flush Locknuts mounted on Right Cover!
      // A) Fixed Inner Structural 2.0 mm Support Rails (y=±0.137, z=0.1335 flush with outer wall hems!) + 6× Vertical Tubular Standoffs + 12× Brass PEM Rivnuts!
      for (const s of [1, -1]) {
        // Longitudinal 2.0 mm bent aluminum inner support ledge rail (x in [-0.260, +0.092], z in [0.1325, 0.1345])
        queuePart(meshes.flatBox, M.boxAt(mDeck, -0.084, s * 0.137, 0.1335, 0.352, 0.011, 0.0020), [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain, false);
        for (const sxSt of [-0.246, -0.085, 0.085]) {
          // Vertical Ø7 mm aluminum standoff pillar + bottom flange (flush on 3.0 mm deck top z=0.0685 up to rail underside z=0.1325!)
          queuePart(meshes.cyl, M.boxAt(mDeck, sxSt, s * 0.137, 0.1005, 0.0070, 0.0070, 0.0640), C_ALU, 0.90, 0.22, T_AMB+2, 0, null, true);
          queuePart(meshes.cyl, M.boxAt(mDeck, sxSt, s * 0.137, 0.0695, 0.0120, 0.0120, 0.0020), C_ALU, 0.90, 0.22, T_AMB+2, 0, null, false);
          // Inner & Outer Brass M3 PEM Threaded Rivnuts directly underneath 2.0 mm flange (z in [0.1275, 0.1325])!
          for (const syRv of [s * 0.137, s * 0.187]) {
            queuePart(meshes.cyl, M.boxAt(mDeck, sxSt, syRv, 0.1300, 0.0066, 0.0066, 0.0050), C_BRS, 0.92, 0.20, T_AMB+2, 0, null, false);
          }
        }
      }
      // Helper: Thin matte-black PETG dust-filter retainer frame + fine woven PVC/stainless dust-filter mesh flush under 2.0 mm plate (z = 0.1350)!
      const dClogTop = (P.lab && P.lab.dust) ? (P.lab.dust.clogPct / 100.0) : 0;
      const drawVentMesh = (cxM, cyM, wM, hM, tag) => {
        const mTint = [1.0 + dClogTop * 0.35, 1.0 + dClogTop * 0.22, 1.0 + dClogTop * 0.06, 1];
        queuePart(meshes.flatBox, M.boxAt(mPlates, cxM, cyM, 0.13475, wM, hM, 0.0004), mTint, 0.35 * (1 - dClogTop * 0.7), 0.55 + dClogTop * 0.38, T_AMB+2, 0, tex.ventMesh, false, tag);
        if (dClogTop > 0.25 && !thermal) {
          queuePart(meshes.flatBox, M.boxAt(mPlates, cxM, cyM, 0.1344, wM * (0.45 + 0.50 * dClogTop), hM * (0.45 + 0.50 * dClogTop), 0.0004), [0.46,0.42,0.36,1], 0.04, 0.95, T_AMB+3, 0, null, false, tag);
        }
        const bw = 0.0024, fz = 0.1342;
        queuePart(meshes.flatBox, M.boxAt(mPlates, cxM, cyM + (hM - bw)*0.5, fz, wM, bw, 0.0010), [0.07,0.08,0.10,1], 0.10, 0.68, T_AMB+2, 0, null, false, tag);
        queuePart(meshes.flatBox, M.boxAt(mPlates, cxM, cyM - (hM - bw)*0.5, fz, wM, bw, 0.0010), [0.07,0.08,0.10,1], 0.10, 0.68, T_AMB+2, 0, null, false, tag);
        queuePart(meshes.flatBox, M.boxAt(mPlates, cxM + (wM - bw)*0.5, cyM, fz, bw, hM, 0.0010), [0.07,0.08,0.10,1], 0.10, 0.68, T_AMB+2, 0, null, false, tag);
        queuePart(meshes.flatBox, M.boxAt(mPlates, cxM - (wM - bw)*0.5, cyM, fz, bw, hM, 0.0010), [0.07,0.08,0.10,1], 0.10, 0.68, T_AMB+2, 0, null, false, tag);
      };
      // B) Removable 2.0 mm Slotted Gold CNC Side Cover Plates (z in [0.1350, 0.1370]) + Dust-Filter Meshes + 4 Buyable Service Components!
      addPickable('servicePanel', M.m4Pt(mPlates, [-0.060, -0.162, 0.142]), 0.072, 3);
      if (!cut || exp > 0.05) {
        const mSidePl = M.m4Mul(mPlates, M.m4Trans(0, 0, 0.1360));
        // Left & Right 2.0 mm CNC Laser-Cut Slotted Brushed-Gold Side Covers (100% coplanar z = 0.1360 with RPi 5 nose covers!)
        queuePart(meshes.sideCoverL, mSidePl, [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain, true, 'cableDuct');
        queuePart(meshes.sideCoverR, mSidePl, [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain, true, 'servicePanel');
        // Fine Black Dust-Filter Mesh Screens + PETG Retainer Frames mounted directly underneath ALL 4 side vent slot zones!
        drawVentMesh(-0.202,  0.162, 0.064, 0.038, 'cableDuct');    // Rear-Left convective channel exhaust
        drawVentMesh( 0.053,  0.162, 0.046, 0.038, 'cableDuct');    // Front-Left above HX711 & 12V grommet
        drawVentMesh(-0.202, -0.162, 0.064, 0.038, 'servicePanel'); // Rear-Right symmetrical channel exhaust
        drawVentMesh( 0.053, -0.162, 0.046, 0.038, 'servicePanel'); // Front-Right above 12V grommet & IRF520 bay
        // Crisp Laser-Etched Brushed-Gold Legend Strip flush on top of Right Cover (z = 0.1371)
        queuePart(meshes.flatBox, M.boxAt(mPlates, -0.064, -0.1845, 0.1371, 0.184, 0.0095, 0.0002), [1,1,1,1], 0.82, 0.26, T_AMB+2, 0, tex.srvLabels, false, 'servicePanel');
        // Left Cover: Drilled Ø10 mm Black Rubber Pass-Through Grommet at (0.024, +0.137, 0.1360) where MC-38 Reed Switch wire drops cleanly inside!
        queuePart(meshes.cyl, M.boxAt(mPlates, 0.024, 0.137, 0.1360, 0.0105, 0.0105, 0.0036), [0.06,0.07,0.09,1], 0.08, 0.78, T_AMB+2, 0, null, false, 'coldchain');
        for (const s of [1, -1]) {
          // 0.5 mm compressed Black EPDM weather-seal gasket lip seated flush between rail (0.1345) & cover underside (0.1350)!
          queuePart(meshes.flatBox, M.boxAt(mPlates, -0.0855, s * 0.191, 0.13475, 0.354, 0.0032, 0.0006), [0.05,0.06,0.08,1], 0.04, 0.88, T_AMB+2, 0, null, false);
          queuePart(meshes.flatBox, M.boxAt(mPlates, -0.0855, s * 0.133, 0.13475, 0.354, 0.0032, 0.0006), [0.05,0.06,0.08,1], 0.04, 0.88, T_AMB+2, 0, null, false);
          // 6× True-Scale Stainless M3×10 DIN 912 Socket-Head Cap Screws + DIN 125 Washers + Visible M3 Threaded Shanks into PEM Rivnuts!
          for (const sxSc of [-0.246, -0.085, 0.085]) {
            for (const sySc of [s * 0.137, s * 0.187]) {
              queuePart(meshes.cyl, M.boxAt(mPlates, sxSc, sySc, 0.13725, 0.0070, 0.0070, 0.0005), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false);
              queuePart(meshes.cyl, M.boxAt(mPlates, sxSc, sySc, 0.13890, 0.0055, 0.0055, 0.0028), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false);
              queuePart(meshes.cyl, M.boxAt(mPlates, sxSc, sySc, 0.14035, 0.0025, 0.0025, 0.0005), [0.06,0.07,0.09,1], 0.20, 0.75, T_AMB+2, 0, null, false);
              queuePart(meshes.cyl, M.boxAt(mPlates, sxSc, sySc, 0.13225, 0.0030, 0.0030, 0.0095), C_STL, 0.92, 0.20, T_AMB+2, 0, tex.threadM8, false);
            }
          }
        }

        // --- 4 REAL INDIVIDUAL OFF-THE-SHELF BUYABLE PANEL-MOUNT COMPONENTS MOUNTED INTO 2.0 mm RIGHT GOLD COVER (top = 0.1370, bottom = 0.1350)! ---
        const spY = -0.162, spZ = 0.1370, spBot = 0.1350;
        // 1) Off-the-Shelf Round Panel-Mount USB 3.0 Flush-Mount Cable (Ø22 mm hole, M22 threaded barrel + flush M22 hex locknut underneath!)
        const usbX = -0.118;
        queuePart(meshes.cyl,     M.boxAt(mPlates, usbX, spY, spZ + 0.0005, 0.0285, 0.0285, 0.0010), [0.05,0.06,0.08,1], 0.06, 0.85, T_AMB+3, 0, null, false, 'servicePanel');
        queuePart(meshes.cyl,     M.boxAt(mPlates, usbX, spY, spZ + 0.0024, 0.0265, 0.0265, 0.0030), [0.09,0.10,0.12,1], 0.16, 0.48, T_AMB+4, 0, null, true,  'servicePanel');
        queuePart(meshes.bevBox,  M.boxAt(mPlates, usbX, spY, spZ + 0.0038, 0.0155, 0.0082, 0.0020), C_STL, 0.94, 0.18, T_AMB+5, 0, null, false, 'servicePanel');
        queuePart(meshes.flatBox, M.boxAt(mPlates, usbX, spY, spZ + 0.0048, 0.0132, 0.0062, 0.0008), [0.03,0.04,0.06,1], 0.10, 0.90, T_AMB+5, 0, null, false, 'servicePanel');
        queuePart(meshes.flatBox, M.boxAt(mPlates, usbX, spY + 0.0016, spZ + 0.0051, 0.0124, 0.0022, 0.0010), [0.08,0.48,0.98,1], 0.15, 0.25, T_AMB+5, 0.28, null, false, 'servicePanel');
        // Tethered black rubber IP65 USB dust cap resting cleanly beside bezel
        queuePart(meshes.wireSrvUsbCap, mPlates, [0.06,0.07,0.09,1], 0.06, 0.82, T_AMB+3, 0, null, false, 'servicePanel');
        queuePart(meshes.cyl, M.boxAt(mPlates, usbX - 0.030, spY, spZ + 0.0022, 0.0200, 0.0200, 0.0044), [0.07,0.08,0.10,1], 0.06, 0.84, T_AMB+3, 0, null, true, 'servicePanel');
        // Underneath plate (flush against spBot = 0.1350!): M22 threaded barrel + flush M22 hex locknut + strain-relief boot!
        queuePart(meshes.cyl,    M.boxAt(mPlates, usbX, spY, spBot - 0.0090, 0.0218, 0.0218, 0.0180), [0.22,0.24,0.28,1], 0.18, 0.50, T_AMB+4, 0, tex.threadM8, true,  'servicePanel');
        queuePart(meshes.hexNut, M.boxAt(mPlates, usbX, spY, spBot - 0.0024, 0.0275, 0.0275, 0.0048), [0.11,0.12,0.15,1], 0.16, 0.48, T_AMB+4, 0, null, false, 'servicePanel');
        queuePart(meshes.cyl,    M.boxAt(mPlates, usbX, spY, spBot - 0.0205, 0.0085, 0.0085, 0.0065), [0.06,0.07,0.09,1], 0.08, 0.72, T_AMB+4, 0, null, false, 'servicePanel');

        // 2) Off-the-Shelf Anti-Vandal Stainless Steel 16 mm LED Pushbutton GQ16F-10E (Ø16 mm hole, M16 threaded barrel + flush washer & M16 hex nut!)
        const btnX = -0.060;
        queuePart(meshes.cyl, M.boxAt(mPlates, btnX, spY, spZ + 0.0005, 0.0196, 0.0196, 0.0010), [0.05,0.06,0.08,1], 0.06, 0.85, T_AMB+3, 0, null, false, 'servicePanel');
        queuePart(meshes.cyl, M.boxAt(mPlates, btnX, spY, spZ + 0.0024, 0.0182, 0.0182, 0.0030), C_STL, 0.96, 0.14, T_AMB+4, 0, null, true,  'servicePanel');
        queuePart(meshes.cyl, M.boxAt(mPlates, btnX, spY, spZ + 0.0041, 0.0136, 0.0136, 0.0014), !pwrOn ? [0.10,0.14,0.12,1] : (lockUnlocked ? [1.0,0.22,0.18,1] : [0.14,0.96,0.48,1]), 0.10, 0.18, null, pwrOn ? 0.96 : 0.0, null, false, 'servicePanel');
        queuePart(meshes.cyl, M.boxAt(mPlates, btnX, spY, spZ + (lockUnlocked ? 0.0045 : 0.0057), 0.0102, 0.0102, 0.0030), C_ALU, 0.96, 0.14, T_AMB+4, 0, null, true, 'servicePanel');
        // Underneath plate (flush against spBot = 0.1350!): M16 stainless threaded barrel + DIN 125 washer + M16 hex nut + 4 brass Faston pins!
        queuePart(meshes.cyl,    M.boxAt(mPlates, btnX, spY, spBot - 0.0095, 0.0158, 0.0158, 0.0190), C_STL, 0.92, 0.20, T_AMB+4, 0, tex.threadM8, true,  'servicePanel');
        queuePart(meshes.cyl,    M.boxAt(mPlates, btnX, spY, spBot - 0.0005, 0.0218, 0.0218, 0.0010), C_ALU, 0.92, 0.20, T_AMB+4, 0, null, false, 'servicePanel');
        queuePart(meshes.hexNut, M.boxAt(mPlates, btnX, spY, spBot - 0.0031, 0.0205, 0.0205, 0.0042), C_STL, 0.95, 0.16, T_AMB+4, 0, null, false, 'servicePanel');
        for (const [pxP, pyP] of [[-0.0035,-0.0035],[0.0035,-0.0035],[-0.0035,0.0035],[0.0035,0.0035]]) {
          queuePart(meshes.flatBox, M.boxAt(mPlates, btnX + pxP, spY + pyP, spBot - 0.0215, 0.0012, 0.0024, 0.0055), C_BRS, 0.94, 0.18, T_AMB+4, 0, null, false, 'servicePanel');
        }

        // 3 & 4) 2× Off-the-Shelf 8 mm Chrome Metal Panel-Mount LED Indicators (XD8-1, Ø8 mm holes, M8 threaded brass barrels + flush M8 washers & nuts!)
        const wifiUp = pwrOn && !(P.hw && P.hw.wifiBlackout);
        const wifiBlink = wifiUp && Math.sin(sim.simTime * 8.5) > -0.35;
        const rosCol = !pwrOn ? [0.06,0.08,0.10,1] : (P.faults.lidarFault ? [1.0,0.18,0.18,1] : (sim.aiSpikeTimer > 0 ? [0.72,0.34,1.0,1] : [0.14,0.96,0.48,1]));
        for (const [lx, lCol, lEm] of [
          [-0.016, wifiBlink ? [0.14,0.78,1.0,1] : [0.05,0.10,0.16,1], wifiBlink ? 0.96 : 0.0],
          [ 0.012, rosCol, pwrOn ? 0.95 : 0.0]
        ]) {
          queuePart(meshes.cyl, M.boxAt(mPlates, lx, spY, spZ + 0.0004, 0.0118, 0.0118, 0.0008), [0.05,0.06,0.08,1], 0.06, 0.85, T_AMB+3, 0, null, false, 'servicePanel');
          queuePart(meshes.cyl, M.boxAt(mPlates, lx, spY, spZ + 0.0023, 0.0108, 0.0108, 0.0032), C_STL, 0.96, 0.12, T_AMB+4, 0, null, true,  'servicePanel');
          queuePart(meshes.cyl, M.boxAt(mPlates, lx, spY, spZ + 0.0044, 0.0062, 0.0062, 0.0028), lCol,  0.10, 0.16, null, lEm, null, false, 'servicePanel');
          // Underneath plate (flush against spBot = 0.1350!): threaded M8 brass barrel + M8 washer + M8 hex nut + heat-shrink boot!
          queuePart(meshes.cyl,    M.boxAt(mPlates, lx, spY, spBot - 0.0070, 0.0078, 0.0078, 0.0140), C_BRS, 0.92, 0.20, T_AMB+4, 0, tex.threadM8, false, 'servicePanel');
          queuePart(meshes.cyl,    M.boxAt(mPlates, lx, spY, spBot - 0.0004, 0.0120, 0.0120, 0.0008), C_ALU, 0.92, 0.20, T_AMB+4, 0, null, false, 'servicePanel');
          queuePart(meshes.hexNut, M.boxAt(mPlates, lx, spY, spBot - 0.0025, 0.0112, 0.0112, 0.0034), C_STL, 0.95, 0.16, T_AMB+4, 0, null, false, 'servicePanel');
          queuePart(meshes.cyl,    M.boxAt(mPlates, lx, spY, spBot - 0.0162, 0.0042, 0.0042, 0.0048), [0.06,0.07,0.09,1], 0.10, 0.65, T_AMB+4, 0, null, false, 'servicePanel');
        }
      }
      // Routed Service Panel Cables dropping cleanly from all 4 drilled components into the Right Cable Duct -> RPi 5 / IRF520 / Deck Grommet!
      queuePart(meshes.wireSrvUsb,  mDeck, [0.09,0.10,0.12,1], 0.10, 0.48, T_AMB+5, 0, null, false, 'servicePanel');
      queuePart(meshes.wireSrvBtn,  mDeck, [0.88,0.20,0.18,1], 0.08, 0.46, T_AMB+4, 0, null, false, 'servicePanel');
      queuePart(meshes.wireSrvCtrl, mDeck, [0.18,0.62,0.96,1], 0.08, 0.48, T_AMB+4, 0, null, false, 'servicePanel');
      queuePart(meshes.wireSrvLed2, mDeck, [0.16,0.82,0.44,1], 0.08, 0.48, T_AMB+4, 0, null, false, 'servicePanel');

      // 3) 2× REAL 1:1 Side Wall Laser ToF Sensors VL53L0X (GY-530, 940 nm) in Stepped Recessed PETG Optical Hood Bezels (centered at z=0.104 on unified walls!)
      for (let ti = 0; ti < 2; ti++) {
        const s = ti === 0 ? 1 : -1;
        const tf = sim.sensors && sim.sensors.sideTof ? sim.sensors.sideTof[ti] : null;
        const tfDist = tf ? tf.dist : 2.0;
        const yBase = s * 0.1950;
        addPickable('sideTof', M.m4Pt(mDeck, [-0.085, s * 0.198, 0.104]), 0.042, 2);
        // Black EPDM rubber dust/splash gasket seated flush against 2.0 mm gold side wall (clean dark border!)
        queuePart(meshes.flatBox, M.boxAt(mDeck, -0.085, yBase + s * 0.0005, 0.104, 0.029, 0.0010, 0.021), [0.05,0.06,0.08,1], 0.06, 0.85, T_AMB+2, 0, null, false, 'sideTof');
        // Stepped 4-wall Matte-Graphite PETG Protective Optical Hood Bezel (TRUE recessed center cavity 15×12 mm — shields SPAD from ceiling glare!)
        queuePart(meshes.bevBox, M.boxAt(mDeck, -0.085, yBase + s * 0.0026, 0.1115, 0.027, 0.0042, 0.0036), [0.14,0.16,0.19,1], 0.12, 0.54, T_AMB+3, 0, tex.petg, true, 'sideTof');
        queuePart(meshes.bevBox, M.boxAt(mDeck, -0.085, yBase + s * 0.0026, 0.0965, 0.027, 0.0042, 0.0036), [0.14,0.16,0.19,1], 0.12, 0.54, T_AMB+3, 0, tex.petg, true, 'sideTof');
        queuePart(meshes.bevBox, M.boxAt(mDeck, -0.0955, yBase + s * 0.0026, 0.104, 0.0060, 0.0042, 0.0124), [0.14,0.16,0.19,1], 0.12, 0.54, T_AMB+3, 0, tex.petg, true, 'sideTof');
        queuePart(meshes.bevBox, M.boxAt(mDeck, -0.0745, yBase + s * 0.0026, 0.104, 0.0060, 0.0042, 0.0124), [0.14,0.16,0.19,1], 0.12, 0.54, T_AMB+3, 0, tex.petg, true, 'sideTof');
        // Real Purple GY-530 VL53L0X Breakout PCB visibly seated inside the optical recess (15×12 mm!)
        queuePart(meshes.flatBox, M.boxAt(mDeck, -0.085, yBase + s * 0.0014, 0.104, 0.0155, 0.0016, 0.0122), [1,1,1,1], 0.22, 0.36, T_AMB+5, 0, tex.vl53l0x, false, 'sideTof');
        // Real Dark Optical LGA-12 VL53L0X Chip Package (7.6×4.6×1.6 mm) with glossy ruby bandpass window + central optical baffle!
        queuePart(meshes.bevBox, M.boxAt(mDeck, -0.085, yBase + s * 0.0028, 0.1045, 0.0086, 0.0018, 0.0052), [0.06,0.07,0.10,1], 0.32, 0.14, T_AMB+6, 0, null, false, 'sideTof');
        queuePart(meshes.flatBox, M.boxAt(mDeck, -0.085, yBase + s * 0.0038, 0.1045, 0.0010, 0.0008, 0.0042), C_ALU, 0.90, 0.20, T_AMB+6, 0, null, false, 'sideTof');
        // Left Optical Aperture: 940 nm VCSEL Laser Emitter (gold-bronze emitter bezel Ø2.2 mm + ruby-crimson IR lens Ø1.5 mm!)
        queuePart(meshes.cyl, M.boxAt(mDeck, -0.0872, yBase + s * 0.0037, 0.1045, 0.0024, 0.0024, 0.0010, Math.PI/2, 0, 0), C_BRS, 0.92, 0.22, T_AMB+6, 0, null, false, 'sideTof');
        queuePart(meshes.cyl, M.boxAt(mDeck, -0.0872, yBase + s * 0.0041, 0.1045, 0.0016, 0.0016, 0.0008, Math.PI/2, 0, 0), pwrOn ? [0.68,0.06,0.12,1] : [0.16,0.04,0.06,1], 0.18, 0.06, T_AMB+6, pwrOn ? 0.45 : 0, null, false, 'sideTof');
        // Right Optical Aperture: SPAD Photodiode Receiver Array (chrome ring Ø2.8 mm + deep glossy sapphire collector lens Ø2.1 mm!)
        queuePart(meshes.cyl, M.boxAt(mDeck, -0.0825, yBase + s * 0.0037, 0.1045, 0.0029, 0.0029, 0.0010, Math.PI/2, 0, 0), C_STL, 0.94, 0.18, T_AMB+6, 0, null, false, 'sideTof');
        queuePart(meshes.cyl, M.boxAt(mDeck, -0.0825, yBase + s * 0.0041, 0.1045, 0.0021, 0.0021, 0.0008, Math.PI/2, 0, 0), [0.06,0.14,0.34,1], 0.20, 0.05, T_AMB+6, 0.14, null, false, 'sideTof');
        // 2× True-Scale Stainless M2.5 Socket-Head Bolts + Dark Hex Socket Recesses clamping left & right mounting ears!
        for (const ox of [-0.0105, 0.0105]) {
          queuePart(meshes.cyl, M.boxAt(mDeck, -0.085 + ox, yBase + s * 0.0049, 0.104, 0.0036, 0.0036, 0.0015, Math.PI/2, 0, 0), C_STL, 0.96, 0.14, T_AMB+3, 0, null, false, 'sideTof');
          queuePart(meshes.cyl, M.boxAt(mDeck, -0.085 + ox, yBase + s * 0.0057, 0.104, 0.0017, 0.0017, 0.0005, Math.PI/2, 0, 0), [0.05,0.06,0.08,1], 0.2, 0.75, T_AMB+3, 0, null, false, 'sideTof');
        }
        // Subtle 1.6 mm Recessed Status Micro-LED in lower bezel lip (Green = Clear, Amber <500 mm, Red <250 mm!)
        const tfLed = !pwrOn ? [0.06,0.08,0.09,1] : (tfDist < 0.25 ? [1.0,0.16,0.16,1] : (tfDist < 0.50 ? [0.98,0.72,0.12,1] : [0.14,0.92,0.48,1]));
        queuePart(meshes.cyl, M.boxAt(mDeck, -0.085, yBase + s * 0.0047, 0.0966, 0.0018, 0.0018, 0.0008, Math.PI/2, 0, 0), tfLed, 0.12, 0.18, null, pwrOn ? 0.92 : 0, null, false, 'sideTof');
        // Rear backing PCB & I2C header inside the gold tray wall
        queuePart(meshes.flatBox, M.boxAt(mDeck, -0.085, s * 0.1905, 0.104, 0.0155, 0.0022, 0.0122), [1,1,1,1], 0.20, 0.40, T_AMB+5, 0, tex.vl53l0x, false, 'sideTof');
      }
      queuePart(meshes.wireTofL, mDeck, [0.68,0.32,0.96,1], 0.08, 0.50, T_AMB+3, 0, null, false, 'sideTof');
      queuePart(meshes.wireTofR, mDeck, [0.68,0.32,0.96,1], 0.08, 0.50, T_AMB+3, 0, null, false, 'sideTof');
      for (const s of [1, -1]) {
        // Lower 2.0 mm side webs under silicone harness pass-through notches + protective black EPDM edge-trim strip
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.094, s*0.174, 0.0755, 0.0020, 0.040, 0.014), [1,1,1,1], 0.86, 0.24, T_AMB+2, 0, tex.goldGrain);
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.094, s*0.174, 0.0830, 0.0042, 0.038, 0.0030), [0.07,0.08,0.10,1], 0.10, 0.72, T_AMB+2, 0, null, false);
        // CNC 2.0 mm aluminum bottom mounting L-angle + stainless M3 DIN 912 bolt & washer securing bulkhead to 3.0 mm deck (z = 0.0685)
        queuePart(meshes.flatBox, M.boxAt(mDeck, 0.100, s*0.105, 0.0695, 0.010, 0.024, 0.0020), C_ALU, 0.90, 0.22, T_AMB+2, 0, null, false);
        queuePart(meshes.cyl,    M.boxAt(mDeck, 0.101, s*0.105, 0.07075, 0.0070, 0.0070, 0.0005), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false);
        queuePart(meshes.cyl,    M.boxAt(mDeck, 0.101, s*0.105, 0.07240, 0.0055, 0.0055, 0.0028), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false);
      }
      // 2) Longitudinal 2.0 mm divider wall at y = +0.012 separating RPi 5 compartment (y>0.012) from Mast bay (y<0.012), with USB cable arch!
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.135, 0.012, 0.1015, 0.080, 0.0020, 0.0660), [1,1,1,1], 0.86, 0.24, T_AMB+3, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.191, 0.012, 0.1185, 0.032, 0.0020, 0.0320), [1,1,1,1], 0.86, 0.24, T_AMB+3, 0, tex.goldGrain);
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.191, 0.012, 0.1015, 0.032, 0.0042, 0.0030), [0.07,0.08,0.10,1], 0.10, 0.72, T_AMB+3, 0, null, false);
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.217, 0.012, 0.1015, 0.020, 0.0020, 0.0660), [1,1,1,1], 0.86, 0.24, T_AMB+3, 0, tex.goldGrain);
      // Continuous 2.0 mm × 7 mm folded top support flange along divider wall (z in [0.1325, 0.1345])
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.161, 0.012, 0.1335, 0.132, 0.0080, 0.0020), [1,1,1,1], 0.88, 0.22, T_AMB+3, 0, tex.goldGrain);

      // 3× REAL 1:1 HC-SR04 ULTRASONIC SONARS (45 × 20 × 15 mm) on Front Golden Deck Edge (L +32°, C 0°, R -32°)!
      const sonarMounts = [
        { x: 0.278, y:  0.168, z: 0.080, rz:  0.56 },
        { x: 0.296, y:  0.000, z: 0.080, rz:  0.00 },
        { x: 0.278, y: -0.168, z: 0.080, rz: -0.56 }
      ];
      sonarMounts.forEach((sm, si) => {
        const sM = M.m4Mul(M.m4Mul(mDeck, M.m4Trans(sm.x, sm.y, sm.z)), M.m4RotZ(sm.rz));
        const sDist = (sim.sensors && sim.sensors.sonar[si]) ? sim.sensors.sonar[si].dist : 1.20;
        addPickable('sonar', M.m4Pt(sM, [0.006, 0, 0]), 0.044, 2);
        // Real 2.5 mm 3D-printed dark-grey PETG L-bracket (textured layer lines!) bolted to metal deck
        queuePart(meshes.bevBox, M.boxAt(sM, -0.006, 0, -0.0095, 0.015, 0.048, 0.0028), [1,1,1,1], 0.06, 0.56, T_AMB+2, 0, tex.petg, true, 'sonar');
        queuePart(meshes.bevBox, M.boxAt(sM, -0.0025, 0, 0.000, 0.0028, 0.048, 0.022), [1,1,1,1], 0.06, 0.56, T_AMB+2, 0, tex.petg, true, 'sonar');
        for (const by of [-0.016, 0.016]) {
          queuePart(meshes.hexNut, M.boxAt(sM, -0.010, by, -0.006, 0.005, 0.005, 0.003), C_STL, 0.94, 0.18, T_AMB+2, 0, null, false, 'sonar');
        }
        // Royal-blue HC-SR04 PCB (45 × 20 × 2.5 mm) with crisp silkscreen texture
        queuePart(meshes.flatBox, M.boxAt(sM, 0.0005, 0, 0.001, 0.0028, 0.045, 0.020), [1,1,1,1], 0.22, 0.38, T_AMB+5, 0, tex.hcsr04, true, 'sonar');
        // Twin machined aluminum ultrasonic transducer barrels (Ø16 × 12 mm) + recessed dark acoustic steel mesh
        for (const ty of [-0.0125, 0.0125]) {
          queuePart(meshes.cyl, M.boxAt(sM, 0.0075, ty, 0.001, 0.016, 0.016, 0.012, 0, Math.PI/2, 0), C_ALU, 0.92, 0.18, T_AMB+5, 0, null, true, 'sonar');
          queuePart(meshes.cyl, M.boxAt(sM, 0.0080, ty, 0.001, 0.0126, 0.0126, 0.0124, 0, Math.PI/2, 0), [0.08,0.10,0.13,1], 0.48, 0.52, T_AMB+5, 0, null, false, 'sonar');
          queuePart(meshes.cyl, M.boxAt(sM, 0.0083, ty, 0.001, 0.0046, 0.0046, 0.0126, 0, Math.PI/2, 0), C_STL, 0.90, 0.22, T_AMB+5, 0, null, false, 'sonar');
        }
        // 4.000 MHz silver oval quartz crystal oscillator between transducer barrels
        queuePart(meshes.cyl, M.boxAt(sM, 0.0035, 0, 0.0072, 0.004, 0.0095, 0.004, 0, Math.PI/2, 0), C_STL, 0.94, 0.16, T_AMB+5, 0, null, false, 'sonar');
        // 4 gold header pins + black Dupont 4-pin connector behind PCB
        queuePart(meshes.bevBox, M.boxAt(sM, -0.004, 0, -0.006, 0.006, 0.012, 0.006), C_BLK, 0.14, 0.48, T_AMB+4, 0, null, false, 'sonar');
        // Subtle front status LED dot (cyan clear / amber <55cm / red <25cm)
        const sLedC = sDist < 0.25 ? [1.0,0.18,0.18,1] : (sDist < 0.55 ? [0.98,0.72,0.12,1] : [0.14,0.88,1.0,1]);
        queuePart(meshes.flatBox, M.boxAt(sM, 0.0022, 0, -0.005, 0.0016, 0.0032, 0.0032), sLedC, 0.1, 0.2, T_AMB+5, 0.92, null, false, 'sonar');
      });
      queuePart(meshes.wireSonarL, mDeck, [0.36,0.40,0.46,1], 0.08, 0.52, T_AMB+3, 0, null, false, 'sonar');
      queuePart(meshes.wireSonarC, mDeck, [0.36,0.40,0.46,1], 0.08, 0.52, T_AMB+3, 0, null, false, 'sonar');
      queuePart(meshes.wireSonarR, mDeck, [0.36,0.40,0.46,1], 0.08, 0.52, T_AMB+3, 0, null, false, 'sonar');
      // Real Black Rubber Deck Pass-Through Grommets at EVERY upper-deck cable hole (zero naked holes!)
      const deckGrommets = [
        [0.035, 0.168, 0.024], [0.035, -0.168, 0.024], // Twin front silicone harness grommets
        [0.058, 0.156, 0.011],                         // MC-38 reed switch wire grommet
        [0.112,-0.105, 0.012],                         // DS18B20 waterproof probe grommet
        [0.102, 0.042, 0.010],                         // W3230 power cable grommet
        [0.246, 0.148, 0.011], [0.252, 0.000, 0.011], [0.246, -0.148, 0.011], // 3x HC-SR04 grommets
        [0.168, 0.056, 0.011], [0.122, 0.095, 0.011],  // RPi 5 floor-shelf DC-DC 5V & ESP32 USB-C pass-through grommets
        [-0.160, 0.168, 0.011]                         // Rear Wi-Fi coax grommet
      ];
      for (const [gx, gy, gd] of deckGrommets) {
        queuePart(meshes.cyl, M.boxAt(mDeck, gx, gy, 0.069, gd, gd, 0.005), [0.07,0.08,0.10,1], 0.12, 0.65, T_AMB+2, 0, null, false);
      }

      // Raspberry Pi 5 (85×56×17 mm exact 1:1!) mounted on 4× Brass M2.5 Standoffs + Official Finned Active Cooler (lifts on mRpi!)
      addPickable('rpi5', M.m4Pt(mRpi, [0.150, 0.078, 0.105]), 0.085, 1);
      for (const [ox, oy] of [[-0.036,-0.022],[0.036,-0.022],[-0.036,0.022],[0.036,0.022]]) {
        queuePart(meshes.hexNut, M.boxAt(mRpi, 0.145 + ox, 0.075 + oy, 0.0715, 0.0052, 0.0052, 0.0058), C_BRS, 0.92, 0.20, sim.temp.rpi*0.5, 0, null, false, 'rpi5');
        queuePart(meshes.cyl,    M.boxAt(mRpi, 0.145 + ox, 0.075 + oy, 0.0772, 0.0044, 0.0044, 0.0018), C_STL, 0.95, 0.16, sim.temp.rpi*0.5, 0, null, false, 'rpi5');
      }
      queuePart(meshes.flatBox, M.boxAt(mRpi, 0.145, 0.075, 0.075, 0.085, 0.056, 0.003), [1,1,1,1], 0.18, 0.42, sim.temp.rpi, 0, tex.rpi5, true, 'rpi5');
      queuePart(meshes.bevBox, M.boxAt(mRpi, 0.138, 0.075, 0.083, 0.064, 0.043, 0.006), C_ALU, 0.92, 0.22, sim.temp.rpi*0.92, 0, null, true, 'rpi5');
      for (let rf = -4; rf <= 4; rf++) {
        queuePart(meshes.flatBox, M.boxAt(mRpi, 0.148, 0.075 + rf*0.0046, 0.090, 0.036, 0.0016, 0.009), C_ALU, 0.92, 0.22, sim.temp.rpi*0.90, 0, null, false, 'rpi5');
      }
      queuePart(meshes.cyl, M.boxAt(mRpi, 0.124, 0.075, 0.091, 0.030, 0.030, 0.008), P.faults.fanFault?[0.45,0.12,0.12,1]:C_BLK, 0.16, 0.44, sim.temp.rpi*0.85, 0, null, true, 'rpi5');
      queuePart(meshes.cyl, M.boxAt(mRpi, 0.124, 0.075, 0.096, 0.012, 0.012, 0.003), [0.22,0.24,0.28,1], 0.35, 0.35, sim.temp.rpi*0.85, 0, null, false, 'rpi5');
      queuePart(meshes.bevBox, M.boxAt(mRpi, 0.180, 0.056, 0.085, 0.017, 0.014, 0.015), C_STL, 0.95, 0.16, sim.temp.rpi*0.80, 0, null, true, 'rpi5');
      queuePart(meshes.bevBox, M.boxAt(mRpi, 0.180, 0.075, 0.085, 0.017, 0.014, 0.015), C_STL, 0.95, 0.16, sim.temp.rpi*0.80, 0, null, true, 'rpi5');
      queuePart(meshes.flatBox, M.boxAt(mRpi, 0.189, 0.075, 0.085, 0.001, 0.010, 0.011), [0.10,0.46,0.96,1], 0.2, 0.3, sim.temp.rpi*0.80, 0, null, false, 'rpi5');
      queuePart(meshes.bevBox, M.boxAt(mRpi, 0.180, 0.094, 0.085, 0.019, 0.016, 0.014), C_STL, 0.95, 0.16, sim.temp.rpi*0.80, 0, null, true, 'rpi5');
      queuePart(meshes.flatBox, M.boxAt(mRpi, 0.132, 0.050, 0.082, 0.006, 0.006, 0.004), sim.aiSpikeTimer>0?[0.7,0.3,1,1]:[0.22,1.0,0.42,1], 0.1, 0.2, sim.temp.rpi, 0.95, null, false, 'rpi5');
      queuePart(meshes.cableRedLoop, mDeck, C_RED, 0.06, 0.42, sim.temp.battery);
      queuePart(meshes.cableRedLoop2, mDeck, [0.76,0.12,0.12,1], 0.06, 0.42, sim.temp.battery);
      queuePart(meshes.cableBlueLoop, mDeck, C_BLU, 0.06, 0.42, sim.temp.battery);
      queuePart(meshes.cableLidar, mMast, C_BLK, 0.08, 0.52, T_AMB+3);
      queuePart(meshes.cableCam, mMast, C_BLK, 0.08, 0.52, T_AMB+3);
      queuePart(meshes.wireWifiCoax, mDeck, [0.09,0.10,0.12,1], 0.10, 0.52, T_AMB+2);
      // Black USB-A connector boots plugged cleanly into RPi 5 USB 2.0 (LiDAR) & USB 3.0 (Camera) ports!
      queuePart(meshes.bevBox, M.boxAt(mRpi, 0.194, 0.056, 0.085, 0.015, 0.012, 0.009), C_BLK, 0.14, 0.46, T_AMB+6, 0, null, false, 'rpi5');
      queuePart(meshes.bevBox, M.boxAt(mRpi, 0.194, 0.075, 0.085, 0.015, 0.012, 0.009), C_BLK, 0.14, 0.46, T_AMB+6, 0, null, false, 'rpi5');

      // 10× Real Physical Welded 2.0 mm M3 Corner Mounting Ears + Brass Threaded PEM Rivnuts on Fixed Nose Frame (mDeck)
      const coverBolts = [
        [0.103,  0.185], [0.154,  0.185], [0.219,  0.121], [0.219,  0.021], [0.103,  0.021],
        [0.103, -0.185], [0.154, -0.185], [0.219, -0.121], [0.219,  0.002], [0.103,  0.002]
      ];
      for (const [bxB, byB] of coverBolts) {
        // Folded 15×15×2.0 mm gold aluminum corner mounting tab welded flush to wall flange (z in [0.1325, 0.1345])
        queuePart(meshes.flatBox, M.boxAt(mDeck, bxB, byB, 0.1335, 0.015, 0.015, 0.0020), [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain, false);
        // Brass M3 threaded PEM rivnut / knurled standoff boss directly underneath tab (z in [0.1275, 0.1325]) + dark tapped M3 bore!
        queuePart(meshes.cyl, M.boxAt(mDeck, bxB, byB, 0.1300, 0.0066, 0.0066, 0.0050), C_BRS, 0.92, 0.20, T_AMB+2, 0, null, false);
        queuePart(meshes.cyl, M.boxAt(mDeck, bxB, byB, 0.1345, 0.0032, 0.0032, 0.0008), [0.05,0.06,0.08,1], 0.2, 0.8, T_AMB+2, 0, null, false);
      }

      if (!cut || exp > 0.05) {
        // Exact 1:1 2.0 mm CNC Laser-Cut Octagonal-Chamfered Top Cover Plates (z in [0.1350, 0.1370]) WITH REAL PHYSICAL THROUGH-SLOTS + Dust-Filter Screens!
        const mPlZ = M.m4Mul(mPlates, M.m4Trans(0, 0, 0.1360));
        queuePart(meshes.coverPlateL, mPlZ, [1,1,1,1], 0.88, 0.22, T_AMB+3, 0, tex.goldGrain, true, 'rpi5');
        queuePart(meshes.coverPlateR, mPlZ, [1,1,1,1], 0.88, 0.22, T_AMB+3, 0, tex.goldGrain, true);
        drawVentMesh(0.151,  0.086, 0.078, 0.072, 'rpi5');  // Dust filter over RPi 5 Active Cooler
        drawVentMesh(0.133, -0.131, 0.050, 0.054, 'audio'); // Dust filter over Audio / IRF520 bay
        // 0.5 mm compressed Black EPDM Perimeter Weather-Seal Gasket Lip seated flush between flange (0.1345) & cover underside (0.1350)!
        queuePart(meshes.flatBox, M.boxAt(mPlates, 0.161,  0.012, 0.13475, 0.131, 0.0032, 0.0006), [0.05,0.06,0.08,1], 0.04, 0.88, T_AMB+2, 0, null, false);
        queuePart(meshes.flatBox, M.boxAt(mPlates, 0.096,  0.000, 0.13475, 0.0032, 0.382, 0.0006), [0.05,0.06,0.08,1], 0.04, 0.88, T_AMB+2, 0, null, false);
        queuePart(meshes.flatBox, M.boxAt(mPlates, 0.226,  0.000, 0.13475, 0.0032, 0.248, 0.0006), [0.05,0.06,0.08,1], 0.04, 0.88, T_AMB+2, 0, null, false);
        // Subtle recessed anodized service finger-lift trim strips flush on top of 2.0 mm covers (z = 0.1372)
        queuePart(meshes.flatBox, M.boxAt(mPlates, 0.104,  0.092, 0.1372, 0.006, 0.024, 0.0006), [0.16,0.18,0.22,1], 0.65, 0.35, T_AMB+2, 0, null, false, 'rpi5');
        queuePart(meshes.flatBox, M.boxAt(mPlates, 0.104, -0.092, 0.1372, 0.006, 0.024, 0.0006), [0.16,0.18,0.22,1], 0.65, 0.35, T_AMB+2, 0, null, false);
        // Machined 2-Piece Aluminum Split Mast Deck Collar (flush on cover top z = 0.1370!) + EPDM boot + 4× M3 DIN 912 screws!
        queuePart(meshes.cyl, M.boxAt(mPlates, 0.168, -0.055, 0.1400, 0.052, 0.052, 0.0060), C_ALU, 0.92, 0.20, T_AMB+3, 0, null, true);
        queuePart(meshes.flatBox, M.boxAt(mPlates, 0.168, -0.055, 0.1402, 0.053, 0.0016, 0.0062), [0.08,0.09,0.11,1], 0.25, 0.65, T_AMB+3, 0, null, false);
        queuePart(meshes.cyl, M.boxAt(mPlates, 0.168, -0.055, 0.1440, 0.036, 0.036, 0.0048), [0.07,0.08,0.10,1], 0.08, 0.78, T_AMB+3, 0, null, false);
        for (const [cxM, cyM] of [[-0.019,-0.012],[0.019,-0.012],[-0.019,0.012],[0.019,0.012]]) {
          queuePart(meshes.cyl, M.boxAt(mPlates, 0.168 + cxM, -0.055 + cyM, 0.14325, 0.0070, 0.0070, 0.0005), C_ALU, 0.92, 0.20, T_AMB+3, 0, null, false);
          queuePart(meshes.cyl, M.boxAt(mPlates, 0.168 + cxM, -0.055 + cyM, 0.14490, 0.0055, 0.0055, 0.0028), C_STL, 0.96, 0.14, T_AMB+3, 0, null, false);
          queuePart(meshes.cyl, M.boxAt(mPlates, 0.168 + cxM, -0.055 + cyM, 0.14635, 0.0025, 0.0025, 0.0005), [0.06,0.07,0.09,1], 0.2, 0.7, T_AMB+3, 0, null, false);
        }
        // Rubber cable-pass grommet behind mast collar where LiDAR & Camera cables drop cleanly inside!
        queuePart(meshes.cyl, M.boxAt(mPlates, 0.139, -0.055, 0.1372, 0.016, 0.016, 0.0044), [0.07,0.08,0.10,1], 0.10, 0.72, T_AMB+3, 0, null, false);
        // 10× True-Scale Stainless M3×10 DIN 912 Socket-Head Cap Screws + DIN 125 Washers + Visible M3 Threaded Shanks into PEM Rivnuts!
        for (const [sx, sy] of coverBolts) {
          queuePart(meshes.cyl, M.boxAt(mPlates, sx, sy, 0.13725, 0.0070, 0.0070, 0.0005), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false);
          queuePart(meshes.cyl, M.boxAt(mPlates, sx, sy, 0.13890, 0.0055, 0.0055, 0.0028), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false);
          queuePart(meshes.cyl, M.boxAt(mPlates, sx, sy, 0.14035, 0.0025, 0.0025, 0.0005), [0.06,0.07,0.09,1], 0.20, 0.75, T_AMB+2, 0, null, false);
          queuePart(meshes.cyl, M.boxAt(mPlates, sx, sy, 0.13225, 0.0030, 0.0030, 0.0095), C_STL, 0.92, 0.20, T_AMB+2, 0, tex.threadM8, false);
        }
      }
      // Rear Dual-Band Wi-Fi 5 dBi Dipole Antenna — Brass RP-SMA Bulkhead flush on 2.0 mm Rear Gold Wall (x = -0.2660 outer / -0.2640 inner)!
      queuePart(meshes.cyl,    M.boxAt(mDeck, -0.2670, 0.168, 0.105, 0.0140, 0.0140, 0.0020, 0, Math.PI/2, 0), C_BRS, 0.92, 0.18, T_AMB+2);
      queuePart(meshes.hexNut, M.boxAt(mDeck, -0.2705, 0.168, 0.105, 0.0120, 0.0120, 0.0050, 0, Math.PI/2, 0), C_BRS, 0.92, 0.18, T_AMB+2);
      queuePart(meshes.cyl,    M.boxAt(mDeck, -0.2625, 0.168, 0.105, 0.0064, 0.0064, 0.0080, 0, Math.PI/2, 0), C_BRS, 0.92, 0.18, T_AMB+2, 0, tex.threadM8, false);
      queuePart(meshes.hexNut, M.boxAt(mDeck, -0.2622, 0.168, 0.105, 0.0110, 0.0110, 0.0036, 0, Math.PI/2, 0), C_BRS, 0.92, 0.18, T_AMB+2);
      queuePart(meshes.cyl,    M.boxAt(mDeck, -0.2755, 0.168, 0.118, 0.013, 0.013, 0.028), C_BLK, 0.14, 0.42, T_AMB+2);
      queuePart(meshes.cyl,    M.boxAt(mDeck, -0.2830, 0.168, 0.228, 0.010, 0.010, 0.20, 0, -0.07, 0), C_BLK, 0.12, 0.46, T_AMB+2);

      // Front PVC Differential Crossbar (100% symmetrical centered pivot hub + steel shaft anchored into solid front steel wall flange!)
      const diffTwist = (sim.rockerAng[0] - sim.rockerAng[1]) * 0.45;
      const diffM = M.m4Mul(M.m4Mul(chM, M.m4Trans(0.240, 0, 0.010)), M.m4RotX(diffTwist));
      addPickable('suspension', M.m4Pt(diffM, [0, 0, 0]), 0.10);
      queuePart(meshes.cyl, M.boxAt(diffM, 0, 0, 0, 0.028, 0.028, 0.36, Math.PI/2, 0, 0), [0.70,0.74,0.79,1], 0.14, 0.34, T_AMB+1, 0, null, true, 'suspension');
      // Centered 3D-printed PETG pivot tee hub (y = 0.0 exact!) + steel rear pivot axle shaft + front M6 washer & hex bolt!
      queuePart(meshes.cyl, M.boxAt(diffM,  0.000, 0.0, 0, 0.044, 0.044, 0.068, Math.PI/2, 0, 0), [0.46,0.50,0.56,1], 0.18, 0.40, T_AMB+1, 0, null, true, 'suspension');
      queuePart(meshes.cyl, M.boxAt(diffM, -0.012, 0.0, 0, 0.018, 0.018, 0.026, 0, Math.PI/2, 0), C_STL, 0.92, 0.20, T_AMB+1, 0, null, true, 'suspension');
      queuePart(meshes.cyl, M.boxAt(diffM,  0.022, 0.0, 0, 0.036, 0.036, 0.032, 0, Math.PI/2, 0), [0.42,0.46,0.52,1], 0.18, 0.40, T_AMB+1, 0, null, true, 'suspension');
      queuePart(meshes.cyl, M.boxAt(diffM,  0.039, 0.0, 0, 0.021, 0.021, 0.0025, 0, Math.PI/2, 0), C_ALU, 0.92, 0.20, T_AMB+1, 0, null, false, 'suspension');
      queuePart(meshes.hexNut, M.boxAt(diffM, 0.043, 0.0, 0, 0.016, 0.016, 0.008, 0, Math.PI/2, 0), C_STL, 0.94, 0.18, T_AMB+1, 0, null, true, 'suspension');
      queuePart(meshes.cyl, M.boxAt(diffM, 0,  0.178, 0, 0.040, 0.040, 0.048, Math.PI/2, 0, 0), [0.46,0.50,0.56,1], 0.18, 0.40, T_AMB+1, 0, null, true, 'suspension');
      queuePart(meshes.cyl, M.boxAt(diffM, 0, -0.178, 0, 0.040, 0.040, 0.048, Math.PI/2, 0, 0), [0.46,0.50,0.56,1], 0.18, 0.40, T_AMB+1, 0, null, true, 'suspension');
      queuePart(meshes.hexNut, M.boxAt(diffM, 0,  0.203, 0, 0.014, 0.014, 0.007, Math.PI/2, 0, 0), C_STL, 0.94, 0.18, T_AMB+1, 0, null, false, 'suspension');
      queuePart(meshes.hexNut, M.boxAt(diffM, 0, -0.203, 0, 0.014, 0.014, 0.007, Math.PI/2, 0, 0), C_STL, 0.94, 0.18, T_AMB+1, 0, null, false, 'suspension');
      const pDiffCorner = [M.m4Pt(diffM, [0, 0.178, 0]), M.m4Pt(diffM, [0, -0.178, 0])];

      // Satin Gold Sensor Mast + Logitech C270 + Chamfered RPLIDAR C1 (separated cleanly on mMast / mLidar!)
      const my = -0.055;
      addPickable('camera', M.m4Pt(mMast, [0.195, my, 0.348]), 0.055, 2);
      addPickable('lidar',  M.m4Pt(mLidar, [0.172, my, 0.418]), 0.060, 2);
      queuePart(meshes.cyl, M.boxAt(mMast, 0.168, my, 0.088, 0.060, 0.060, 0.034), C_ALU, 0.88, 0.24, T_AMB+2);
      queuePart(meshes.cyl, M.boxAt(mMast, 0.168, my, 0.215, 0.030, 0.030, 0.23), [1,1,1,1], 0.88, 0.22, T_AMB+2, 0, tex.goldGrain);
      for (const zt of [0.165, 0.250]) {
        queuePart(meshes.cyl, M.boxAt(mMast, 0.168, my, zt, 0.036, 0.036, 0.006), C_BLK, 0.08, 0.55, T_AMB+2);
        queuePart(meshes.bevBox, M.boxAt(mMast, 0.148, my, zt, 0.010, 0.010, 0.009), C_BLK, 0.08, 0.55, T_AMB+2);
      }
      if (viewState.camMode !== 'fpv') {
        queuePart(meshes.bevBox, M.boxAt(mMast, 0.172, my, 0.312, 0.048, 0.062, 0.018), [1,1,1,1], 0.86, 0.24, T_AMB+3, 0, tex.goldGrain, true, 'camera');
        queuePart(meshes.bevBox, M.boxAt(mMast, 0.172, my, 0.352, 0.062, 0.084, 0.068), [1,1,1,1], 0.86, 0.24, T_AMB+3, 0, tex.goldGrain, true, 'camera');
        // REAL 1:1 Logitech C270 HD 720p Webcam (72×31×22 mm) + Bolted PETG Mast Adapter + Articulated Tilt Hinge + Multi-Element Coated Lens & RightSound Mic!
        // 1) Bolted dark-grey PETG mast adapter plate flush against gold mast head (x=0.203) + 2× Stainless M3 mounting bolts & washers
        queuePart(meshes.bevBox, M.boxAt(mMast, 0.2044, my, 0.342, 0.0034, 0.074, 0.020), [1,1,1,1], 0.08, 0.54, T_AMB+4, 0, tex.petg, true, 'camera');
        for (const dyC of [-0.031, 0.031]) {
          queuePart(meshes.cyl, M.boxAt(mMast, 0.2063, my + dyC, 0.342, 0.0064, 0.0064, 0.0008, 0, Math.PI/2, 0), C_ALU, 0.92, 0.20, T_AMB+3, 0, null, false, 'camera');
          queuePart(meshes.cyl, M.boxAt(mMast, 0.2075, my + dyC, 0.342, 0.0046, 0.0046, 0.0018, 0, Math.PI/2, 0), C_STL, 0.96, 0.14, T_AMB+3, 0, null, false, 'camera');
        }
        // 2) Articulated black universal folding clamp & tilt hinge barrel underneath C270 body + side Stainless M3 pivot screw
        queuePart(meshes.bevBox, M.boxAt(mMast, 0.210, my, 0.338, 0.012, 0.028, 0.008), [0.08,0.09,0.11,1], 0.14, 0.50, T_AMB+6, 0, null, true, 'camera');
        queuePart(meshes.cyl,    M.boxAt(mMast, 0.214, my, 0.338, 0.0092, 0.0092, 0.030, Math.PI/2, 0, 0), [0.09,0.10,0.12,1], 0.16, 0.46, T_AMB+6, 0, null, true, 'camera');
        queuePart(meshes.cyl,    M.boxAt(mMast, 0.214, my + 0.0158, 0.338, 0.0048, 0.0048, 0.0018, Math.PI/2, 0, 0), C_STL, 0.95, 0.16, T_AMB+6, 0, null, false, 'camera');
        queuePart(meshes.cyl,    M.boxAt(mMast, 0.214, my - 0.0158, 0.338, 0.0048, 0.0048, 0.0018, Math.PI/2, 0, 0), C_STL, 0.95, 0.16, T_AMB+6, 0, null, false, 'camera');
        // 3) Iconic Rounded Pill-Shaped Matte-Black C270 Body (74×29×20 mm) + Glossy Front Faceplate with Mic Grille & 'logitech HD 720p'!
        queuePart(meshes.bevBox,  M.boxAt(mMast, 0.215, my, 0.355, 0.020, 0.054, 0.029), [0.08,0.09,0.11,1], 0.16, 0.46, T_AMB+10, 0, null, true, 'camera');
        queuePart(meshes.cyl,     M.boxAt(mMast, 0.215, my + 0.027, 0.355, 0.020, 0.020, 0.0286), [0.08,0.09,0.11,1], 0.16, 0.46, T_AMB+10, 0, null, true, 'camera');
        queuePart(meshes.cyl,     M.boxAt(mMast, 0.215, my - 0.027, 0.355, 0.020, 0.020, 0.0286), [0.08,0.09,0.11,1], 0.16, 0.46, T_AMB+10, 0, null, true, 'camera');
        queuePart(meshes.flatBox, M.boxAt(mMast, 0.2252, my, 0.355, 0.0014, 0.058, 0.0252), [1,1,1,1], 0.32, 0.22, T_AMB+10, 0, tex.c270Face, false, 'camera');
        // 4) True Multi-Element Recessed Optical Lens Barrel + Chrome Accent Ring + Convex Sapphire-Coated Glass Lens + Dark Iris Pupil!
        queuePart(meshes.c270LensBarrel, M.boxAt(mMast, 0.2275, my, 0.355, 0.0216, 0.0216, 0.0084, 0, Math.PI/2, 0), [0.06,0.07,0.09,1], 0.28, 0.16, T_AMB+10, 0, null, true, 'camera');
        queuePart(meshes.c270ChromeRing, M.boxAt(mMast, 0.2305, my, 0.355, 0.0188, 0.0188, 0.0028, 0, Math.PI/2, 0), C_ALU, 0.96, 0.12, T_AMB+10, 0, null, false, 'camera');
        queuePart(meshes.c270GlassDome,  M.boxAt(mMast, 0.2286, my, 0.355, 0.0134, 0.0134, 0.0046, 0, Math.PI/2, 0), [0.04,0.13,0.28,1], 0.30, 0.03, T_AMB+10, 0.14, null, false, 'camera');
        queuePart(meshes.cyl,            M.boxAt(mMast, 0.2306, my, 0.355, 0.0052, 0.0052, 0.0010, 0, Math.PI/2, 0), [0.01,0.02,0.04,1], 0.12, 0.05, T_AMB+10, 0, null, false, 'camera');
        queuePart(meshes.cyl,            M.boxAt(mMast, 0.2310, my + 0.0022, 0.3572, 0.0020, 0.0020, 0.0005, 0, Math.PI/2, 0), [0.46,0.82,1.0,1], 0.10, 0.04, null, 0.45, null, false, 'camera');
        // 5) Flush Recessed Emerald-Green Streaming Activity LED inside right LED bezel + Rear Molded USB Strain-Relief Boot!
        queuePart(meshes.flatBox, M.boxAt(mMast, 0.2260, my - 0.0181, 0.3553, 0.0008, 0.0040, 0.0026), pwrOn ? [0.16,0.98,0.44,1] : [0.06,0.14,0.08,1], 0.1, 0.2, null, pwrOn ? 0.96 : 0.0, null, false, 'camera');
        queuePart(meshes.cyl,     M.boxAt(mMast, 0.2035, my + 0.023, 0.352, 0.0056, 0.0056, 0.0080, 0, Math.PI/2, 0), [0.06,0.07,0.09,1], 0.10, 0.68, T_AMB+6, 0, null, false, 'camera');
        // 6) Upgraded Sleek Anodized Mast Auxiliary LED Headlamp Bar (4 individual SMD LED cells + M2.5 end screws!)
        const mastLedOn = pwrOn && (hlOn || cfg.weather === 'night' || cfg.weather === 'fog');
        queuePart(meshes.bevBox, M.boxAt(mMast, 0.207, my, 0.323, 0.010, 0.056, 0.0092), [0.13,0.15,0.19,1], 0.78, 0.26, T_AMB+10, 0, null, true, 'camera');
        queuePart(meshes.flatBox, M.boxAt(mMast, 0.2122, my, 0.323, 0.0012, 0.044, 0.0062), [0.84,0.88,0.92,1], 0.85, 0.14, T_AMB+10, mastLedOn ? 0.35 : 0.0, null, false, 'camera');
        for (let mi = 0; mi < 4; mi++) {
          const lyM = my - 0.015 + mi * 0.010;
          queuePart(meshes.flatBox, M.boxAt(mMast, 0.2130, lyM, 0.323, 0.0010, 0.0052, 0.0042), mastLedOn ? [1.0,0.98,0.90,1] : [0.96,0.74,0.16,1], 0.10, 0.18, T_AMB+12, mastLedOn ? 1.0 : 0.10, null, false, 'camera');
        }
        for (const eyM of [-0.0245, 0.0245]) {
          queuePart(meshes.cyl, M.boxAt(mMast, 0.2124, my + eyM, 0.323, 0.0038, 0.0038, 0.0014, 0, Math.PI/2, 0), C_STL, 0.96, 0.14, T_AMB+6, 0, null, false, 'camera');
        }
        queuePart(meshes.bevBox, M.boxAt(mMast, 0.172, my+0.048, 0.344, 0.018, 0.024, 0.026), [1,1,1,1], 0.06, 0.56, T_AMB+5, 0, tex.petg, true, 'camera');
        // 3.0 mm brushed anodized gold aluminum RPLIDAR C1 top mounting plate + 4× M2.5 corner mounting bolts!
        queuePart(meshes.bevBox, M.boxAt(mLidar, 0.172, my, 0.3910, 0.098, 0.098, 0.0030), [1,1,1,1], 0.88, 0.22, T_AMB+4, 0, tex.goldGrain, true, 'lidar');
        for (const [lxB, lyB] of [[-0.041,-0.041],[0.041,-0.041],[-0.041,0.041],[0.041,0.041]]) {
          queuePart(meshes.cyl, M.boxAt(mLidar, 0.172 + lxB, my + lyB, 0.39275, 0.0060, 0.0060, 0.0005), C_ALU, 0.92, 0.20, T_AMB+4, 0, null, false, 'lidar');
          queuePart(meshes.cyl, M.boxAt(mLidar, 0.172 + lxB, my + lyB, 0.39410, 0.0045, 0.0045, 0.0022), C_STL, 0.96, 0.14, T_AMB+4, 0, null, false, 'lidar');
        }
        queuePart(meshes.cyl, M.boxAt(mLidar, 0.172, my, 0.405, 0.080, 0.080, 0.016), [0.09,0.10,0.12,1], 0.22, 0.38, T_AMB+14, 0, null, true, 'lidar');
        queuePart(meshes.cyl, M.boxAt(mLidar, 0.172, my, 0.417, 0.074, 0.074, 0.015, 0, 0, P.faults.lidarFault?0:sim.lidarRot), [0.03,0.04,0.07,1], 0.15, 0.06, T_AMB+14, 0, null, true, 'lidar');
        queuePart(meshes.lidarCap, M.boxAt(mLidar, 0.172, my, 0.433, 0.082, 0.082, 0.019), [0.10,0.11,0.13,1], 0.24, 0.34, T_AMB+14, 0, null, true, 'lidar');
        queuePart(meshes.cyl, M.boxAt(mLidar, 0.172, my, 0.411, 0.081, 0.081, 0.004), P.faults.lidarFault?[0.9,0.15,0.15,1]:[0.10,0.44,0.96,1], 0.55, 0.22, T_AMB+14, 0.35, null, false, 'lidar');
      }

      // 14L Hollow Insulated Medical Box + 4× Silicone Anti-Vibration Mounts + HX711 5kg Load Cell + PCM Packs & 6 Vials!
      addPickable('box', M.m4Pt(mBox, [-0.085, 0, 0.21]), 0.17);
      const bx = -0.085, bz = 0.175;
      // 4× Real Cylindrical Silicone/Rubber Anti-Vibration Mounts (Ø16×13.5 mm) cushioning 14L Vaccine Box on 3.0 mm Gold Deck (reduces 2.8G stair shocks by 2.6×!)
      for (const [dxV, dyV] of [[-0.145, 0.096],[0.145, 0.096],[-0.145, -0.096],[0.145, -0.096]]) {
        addPickable('loadCell', M.m4Pt(mBox, [bx + dxV, dyV, 0.076]), 0.026, 2);
        // Bottom & top zinc-plated steel M4 bonded washer plates + black elastomeric silicone damper bobbin
        queuePart(meshes.cyl, M.boxAt(mBox, bx + dxV, dyV, 0.0702, 0.017, 0.017, 0.0022), C_STL, 0.92, 0.22, T_AMB+2, 0, null, false, 'loadCell');
        queuePart(meshes.cyl, M.boxAt(mBox, bx + dxV, dyV, 0.0758, 0.0155, 0.0155, 0.0100), [0.08,0.09,0.11,1], 0.05, 0.86, T_AMB+2, 0, null, true, 'loadCell');
        queuePart(meshes.cyl, M.boxAt(mBox, bx + dxV, dyV, 0.0815, 0.017, 0.017, 0.0022), C_STL, 0.92, 0.22, T_AMB+2, 0, null, false, 'loadCell');
      }
      // Green HX711 24-Bit Load Cell Amplifier PCB (34×21 mm) neatly mounted on brass standoffs in front-left pocket beside box!
      addPickable('loadCell', M.m4Pt(mDeck, [0.062, 0.140, 0.076]), 0.030, 3);
      for (const [oxH, oyH] of [[-0.013,-0.008],[0.013,-0.008],[-0.013,0.008],[0.013,0.008]]) {
        queuePart(meshes.cyl, M.boxAt(mDeck, 0.062 + oxH, 0.140 + oyH, 0.0710, 0.0032, 0.0032, 0.0045), C_BRS, 0.92, 0.20, T_AMB+4, 0, null, false, 'loadCell');
      }
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.062, 0.140, 0.0742, 0.034, 0.021, 0.0022), [1,1,1,1], 0.20, 0.40, T_AMB+5, 0, tex.hx711, true, 'loadCell');
      queuePart(meshes.flatBox, M.boxAt(mDeck, 0.052, 0.145, 0.0760, 0.0028, 0.0028, 0.0018), pwrOn ? [0.16,0.96,0.48,1] : [0.10,0.18,0.12,1], 0.1, 0.2, null, pwrOn ? 0.92 : 0, null, false, 'loadCell');
      queuePart(meshes.wireHx711, mBox, [0.22,0.78,0.44,1], 0.08, 0.48, T_AMB+4, 0, null, false, 'loadCell');

      if (sim.lidOpen < 0.02 && !showInt) {
        queuePart(meshes.bevBox, M.boxAt(mBox, bx, 0, bz, 0.35, 0.25, 0.185), [1,1,1,1], 0.86, 0.20, sim.temp.boxCold, 0, tex.foil, true, 'box');
      } else {
        queuePart(meshes.bevBox, M.boxAt(mBox, bx, 0, bz - 0.078, 0.35, 0.25, 0.030), [1,1,1,1], 0.86, 0.20, sim.temp.boxCold, 0, tex.foil, true, 'box');
        queuePart(meshes.bevBox, M.boxAt(mBox, bx + 0.157, 0, bz, 0.036, 0.25, 0.185), [1,1,1,1], 0.86, 0.20, sim.temp.boxCold, 0, tex.foil, true, 'box');
        queuePart(meshes.bevBox, M.boxAt(mBox, bx - 0.157, 0, bz, 0.036, 0.25, 0.185), [1,1,1,1], 0.86, 0.20, sim.temp.boxCold, 0, tex.foil, true, 'box');
        queuePart(meshes.bevBox, M.boxAt(mBox, bx,  0.107, bz, 0.35, 0.036, 0.185), [1,1,1,1], 0.86, 0.20, sim.temp.boxCold, 0, tex.foil, true, 'box');
        queuePart(meshes.bevBox, M.boxAt(mBox, bx, -0.107, bz, 0.35, 0.036, 0.185), [1,1,1,1], 0.86, 0.20, sim.temp.boxCold, 0, tex.foil, true, 'box');
        queuePart(meshes.flatBox, M.boxAt(mBox, bx, 0, bz - 0.060, 0.275, 0.175, 0.008), C_WHT, 0.02, 0.80, sim.temp.boxCold, 0, tex.foam, false, 'box');
        // Continuous Black EPDM Rubber Perimeter Lid-Seal Gasket around top rim of insulated box!
        queuePart(meshes.flatBox, M.boxAt(mBox, bx,  0.107, bz + 0.094, 0.33, 0.008, 0.005), [0.06,0.07,0.09,1], 0.04, 0.82, sim.temp.boxCold+2, 0, null, false, 'box');
        queuePart(meshes.flatBox, M.boxAt(mBox, bx, -0.107, bz + 0.094, 0.33, 0.008, 0.005), [0.06,0.07,0.09,1], 0.04, 0.82, sim.temp.boxCold+2, 0, null, false, 'box');
        queuePart(meshes.flatBox, M.boxAt(mBox, bx + 0.157, 0, bz + 0.094, 0.008, 0.22, 0.005), [0.06,0.07,0.09,1], 0.04, 0.82, sim.temp.boxCold+2, 0, null, false, 'box');
        queuePart(meshes.flatBox, M.boxAt(mBox, bx - 0.157, 0, bz + 0.094, 0.008, 0.22, 0.005), [0.06,0.07,0.09,1], 0.04, 0.82, sim.temp.boxCold+2, 0, null, false, 'box');
        if (cfg.icePacksIn) {
          // Embossed Ribbed Blue HDPE Medical PCM +4°C Freezer Cold-Packs!
          queuePart(meshes.bevBox, M.boxAt(mVials, bx,  0.074, bz - 0.005, 0.24, 0.022, 0.115), [1,1,1,1], 0.12, 0.30, sim.temp.boxCold - 1.5, 0.04, tex.pcmPack, true, 'box');
          queuePart(meshes.bevBox, M.boxAt(mVials, bx, -0.074, bz - 0.005, 0.24, 0.022, 0.115), [1,1,1,1], 0.12, 0.30, sim.temp.boxCold - 1.5, 0.04, tex.pcmPack, true, 'box');
          queuePart(meshes.bevBox, M.boxAt(mVials, bx - 0.122, 0, bz - 0.005, 0.022, 0.125, 0.115), [1,1,1,1], 0.12, 0.30, sim.temp.boxCold - 1.5, 0.04, tex.pcmPack, true, 'box');
          queuePart(meshes.bevBox, M.boxAt(mVials, bx + 0.122, 0, bz - 0.005, 0.022, 0.125, 0.115), [1,1,1,1], 0.12, 0.30, sim.temp.boxCold - 1.5, 0.04, tex.pcmPack, true, 'box');
        }
        // REAL 1:1 5 kg Machined Aluminum Straight-Bar Load Cell (80×12.7×12.7 mm) directly beneath the 6-vial cradle!
        addPickable('loadCell', M.m4Pt(mVials, [bx, 0, bz - 0.052]), 0.048, 3);
        queuePart(meshes.flatBox, M.boxAt(mVials, bx - 0.030, 0, bz - 0.0545, 0.024, 0.024, 0.003), C_ALU, 0.90, 0.24, sim.temp.boxCold, 0, null, false, 'loadCell');
        queuePart(meshes.bevBox, M.boxAt(mVials, bx, 0, bz - 0.0475, 0.080, 0.0127, 0.0127), C_ALU, 0.93, 0.20, sim.temp.boxCold, 0, null, true, 'loadCell');
        // Iconic double figure-8 strain-gauge apertures + white RTV silicone sealant bridge over strain gauges
        for (const oxL of [-0.007, 0.007]) {
          queuePart(meshes.cyl, M.boxAt(mVials, bx + oxL, 0, bz - 0.0475, 0.0085, 0.0085, 0.0132, Math.PI/2, 0, 0), [0.12,0.14,0.17,1], 0.2, 0.8, sim.temp.boxCold, 0, null, false, 'loadCell');
        }
        queuePart(meshes.flatBox, M.boxAt(mVials, bx, 0, bz - 0.0408, 0.022, 0.0115, 0.0014), C_WHT, 0.06, 0.50, sim.temp.boxCold, 0, null, false, 'loadCell');
        for (const oxB of [-0.034, -0.024, 0.024, 0.034]) {
          queuePart(meshes.hexNut, M.boxAt(mVials, bx + oxB, 0, bz - 0.0402, 0.0055, 0.0055, 0.0025), C_STL, 0.96, 0.14, sim.temp.boxCold, 0, null, false, 'loadCell');
        }
        // Aluminum weighing tray platform + white foam 6-vial cradle resting cleanly on sensing end of Load Cell!
        queuePart(meshes.flatBox, M.boxAt(mVials, bx, 0, bz - 0.0392, 0.168, 0.108, 0.0022), C_ALU, 0.90, 0.22, sim.temp.boxCold, 0, null, false, 'loadCell');
        queuePart(meshes.bevBox, M.boxAt(mVials, bx, 0, bz - 0.026, 0.165, 0.105, 0.026), [0.90,0.93,0.96,1], 0.04, 0.78, sim.temp.boxCold, 0, null, true, 'box');
        // 6x Realistic Medical Glass Vaccine Vials (dynamically removed when nurse picks up delivery / HX711 drops to 0g!)
        const vialsIn = !sim.sensors || !sim.sensors.hx711 || sim.sensors.hx711.vialsLoaded;
        if (vialsIn) {
          for (let r = 0; r < 2; r++) {
            for (let col = 0; col < 3; col++) {
              const vx = bx - 0.048 + col * 0.048, vy = -0.026 + r * 0.052;
              const liqC = (col % 2 === 0) ? [0.16, 0.62, 0.96, 1] : [0.16, 0.80, 0.52, 1];
              // Lower vaccine liquid fill inside glass vial
              queuePart(meshes.cyl, M.boxAt(mVials, vx, vy, bz - 0.002, 0.020, 0.020, 0.028), liqC, 0.18, 0.12, sim.temp.boxCold, 0.08, null, false, 'box');
              // Upper clear borosilicate glass neck
              queuePart(meshes.cyl, M.boxAt(mVials, vx, vy, bz + 0.022, 0.022, 0.022, 0.026), [0.84,0.93,0.99,1], 0.15, 0.06, sim.temp.boxCold, 0, null, false, 'box');
              // Crisp white medical wrap-around label ("VACCINE 2-8°C")
              queuePart(meshes.cyl, M.boxAt(mVials, vx, vy, bz + 0.007, 0.0226, 0.0226, 0.022), [1,1,1,1], 0.04, 0.65, sim.temp.boxCold, 0, tex.vialLabel, false, 'box');
              // Crimped metallic aluminum flip-off cap + dark butyl rubber septum
              queuePart(meshes.cyl, M.boxAt(mVials, vx, vy, bz + 0.037, 0.016, 0.016, 0.009), C_ALU, 0.92, 0.18, sim.temp.boxCold, 0, null, false, 'box');
              queuePart(meshes.cyl, M.boxAt(mVials, vx, vy, bz + 0.042, 0.013, 0.013, 0.004), liqC, 0.12, 0.35, sim.temp.boxCold, 0, null, false, 'box');
            }
          }
        }
        // REAL 1:1 Waterproof Stainless DS18B20 Cold-Chain Probe (Ø6×50 mm) + Black Polyolefin Strain-Relief Sleeve inside box!
        addPickable('coldchain', M.m4Pt(mVials, [bx + 0.095, -0.044, bz + 0.012]), 0.042, 2);
        queuePart(meshes.cyl, M.boxAt(mVials, bx + 0.095, -0.044, bz + 0.008, 0.0065, 0.0065, 0.050), C_STL, 0.96, 0.14, sim.temp.boxCold, 0, null, true, 'coldchain');
        queuePart(meshes.cyl, M.boxAt(mVials, bx + 0.095, -0.044, bz + 0.036, 0.0082, 0.0082, 0.015), C_BLK, 0.12, 0.52, sim.temp.boxCold, 0, null, false, 'coldchain');
      }
      queuePart(meshes.flatBox, M.boxAt(mBox, bx,  0.126, 0.174, 0.31, 0.002, 0.086), [1,1,1,1], 0.04, 0.74, sim.temp.boxCold+4, 0, tex.blueTape, false, 'box');
      queuePart(meshes.flatBox, M.boxAt(mBox, bx, -0.126, 0.174, 0.31, 0.002, 0.086), [1,1,1,1], 0.04, 0.74, sim.temp.boxCold+4, 0, tex.blueTape, false, 'box');
      // 4x Shiny Silver Aluminum Foil Corner Reinforcement Tape Strips seated flush along vertical edges of insulated box (zero rear wall clipping!)
      for (const [cx, cy] of [[bx+0.1725,0.1225],[bx+0.1725,-0.1225],[bx-0.1725,0.1225],[bx-0.1725,-0.1225]]) {
        queuePart(meshes.flatBox, M.boxAt(mBox, cx, cy, bz, 0.0065, 0.0065, 0.184), [0.90,0.93,0.97,1], 0.94, 0.14, sim.temp.boxCold+3, 0, null, false, 'box');
      }
      for (const hy of [-0.08, 0.08]) queuePart(meshes.cyl, M.boxAt(mBox, bx - 0.178, hy, 0.266, 0.012, 0.012, 0.036, Math.PI/2, 0, 0), C_STL, 0.92, 0.20, T_AMB);

      const hingeM = M.m4Mul(M.m4Mul(mLidExp, M.m4Trans(bx - 0.178, 0, 0.266)), M.m4RotY(-sim.lidOpen * 1.66));
      queuePart(meshes.lidBox, M.boxAt(hingeM, 0.178, 0, 0.029, 0.365, 0.265, 0.064), [1,1,1,1], 0.02, 0.80, sim.temp.boxCold+5, 0, tex.foam, true, 'box');
      queuePart(meshes.flatBox, M.boxAt(hingeM, 0.178, 0, 0.062, 0.318, 0.218, 0.002), [1,1,1,1], 0.88, 0.18, sim.temp.boxCold+5, 0, tex.foil, false, 'box');
      for (const s of [1, -1]) {
        queuePart(meshes.bevBox, M.boxAt(hingeM, 0.178, s*0.133, 0.020, 0.028, 0.008, 0.024), C_STL, 0.96, 0.14, T_AMB, 0, null, true, 'box');
        queuePart(meshes.bevBox, M.boxAt(hingeM, 0.178, s*0.135, -0.010, 0.022, 0.012, 0.042), C_STL, 0.96, 0.14, T_AMB, 0, null, true, 'box');
        queuePart(meshes.cyl, M.boxAt(hingeM, 0.178, s*0.142, 0.012, 0.007, 0.007, 0.026, 0, Math.PI/2, 0), C_STL, 0.96, 0.12, T_AMB, 0, null, true, 'box');
        queuePart(meshes.cyl, M.boxAt(hingeM, 0.178, s*0.142, -0.022, 0.006, 0.006, 0.020, 0, Math.PI/2, 0), C_STL, 0.96, 0.12, T_AMB, 0, null, false, 'box');
      }

      // REAL 1:1 COLD-CHAIN SENSORS (DS18B20 PG7 Cable Gland + MC-38 Magnetic Reed Switch Pair on Box Rim & Moving Lid!)
      const reedClosed = !sim.sensors || sim.sensors.reedMc38.closed;
      const ccOk = !sim.sensors || sim.sensors.ds18b20.coldChainOk;
      // 1) MC-38 Wired Switch Half on fixed insulated box front-left rim (27 × 8 × 13 mm crisp white ABS block)
      addPickable('coldchain', M.m4Pt(mBox, [bx + 0.135, 0.129, 0.262]), 0.048, 2);
      queuePart(meshes.bevBox, M.boxAt(mBox, bx + 0.135, 0.129, 0.256, 0.027, 0.008, 0.013), C_WHT, 0.08, 0.34, T_AMB+2, 0, null, true, 'coldchain');
      for (const fx of [-0.015, 0.015]) {
        queuePart(meshes.bevBox, M.boxAt(mBox, bx + 0.135 + fx, 0.129, 0.256, 0.005, 0.004, 0.011), C_WHT, 0.08, 0.38, T_AMB+2, 0, null, false, 'coldchain');
        queuePart(meshes.cyl, M.boxAt(mBox, bx + 0.135 + fx, 0.133, 0.256, 0.0032, 0.0032, 0.002, Math.PI/2, 0, 0), C_STL, 0.94, 0.18, T_AMB+2, 0, null, false, 'coldchain');
      }
      // Reed contact live LED indicator (Green = Closed/OK, Bright Red = Lid Open!)
      queuePart(meshes.flatBox, M.boxAt(mBox, bx + 0.135, 0.134, 0.256, 0.0045, 0.0015, 0.0045), reedClosed ? [0.14,0.96,0.48,1] : [1.0,0.18,0.18,1], 0.1, 0.2, T_AMB+2, 0.95, null, false, 'coldchain');
      queuePart(meshes.wireReedMc38, mBox, [0.92,0.94,0.96,1], 0.06, 0.45, T_AMB+2, 0, null, false, 'coldchain');
      // 2) MC-38 Matching Magnet Half bolted to moving foam lid (physically separates when lid opens!)
      queuePart(meshes.bevBox, M.boxAt(hingeM, 0.178 + 0.135, 0.133, 0.009, 0.027, 0.008, 0.013), C_WHT, 0.08, 0.34, T_AMB+2, 0, null, true, 'coldchain');
      for (const fx of [-0.015, 0.015]) {
        queuePart(meshes.bevBox, M.boxAt(hingeM, 0.178 + 0.135 + fx, 0.133, 0.009, 0.005, 0.004, 0.011), C_WHT, 0.08, 0.38, T_AMB+2, 0, null, false, 'coldchain');
        queuePart(meshes.cyl, M.boxAt(hingeM, 0.178 + 0.135 + fx, 0.137, 0.009, 0.0032, 0.0032, 0.002, Math.PI/2, 0, 0), C_STL, 0.94, 0.18, T_AMB+2, 0, null, false, 'coldchain');
      }
      // 3) External Waterproof PG7 Cable Gland & 1-Wire Probe Cable for DS18B20 on front-right of box!
      addPickable('coldchain', M.m4Pt(mBox, [0.094, -0.052, 0.232]), 0.044, 2);
      queuePart(meshes.hexNut, M.boxAt(mBox, 0.092, -0.052, 0.232, 0.016, 0.016, 0.007, 0, Math.PI/2, 0), C_STL, 0.94, 0.18, T_AMB+2, 0, null, true, 'coldchain');
      queuePart(meshes.cyl, M.boxAt(mBox, 0.099, -0.052, 0.232, 0.012, 0.012, 0.014, 0, Math.PI/2, 0), C_BLK, 0.14, 0.46, T_AMB+2, 0, null, true, 'coldchain');
      queuePart(meshes.flatBox, M.boxAt(mBox, 0.094, -0.036, 0.232, 0.004, 0.005, 0.005), ccOk ? [0.14,0.88,1.0,1] : [1.0,0.18,0.18,1], 0.1, 0.2, T_AMB+2, 0.95, null, false, 'coldchain');
      queuePart(meshes.wireDs18b20, mBox, C_BLK, 0.08, 0.50, T_AMB+2, 0, null, false, 'coldchain');

      // 4) 12V Mini-Solenoid Medical Box Lock (LY-03, 27×29×18 mm steel body + animated retracting brass latch bolt!)
      const lkRetract = (sim.sensors && sim.sensors.medLock && !sim.sensors.medLock.locked) ? 0.008 : 0.0;
      addPickable('medlock', M.m4Pt(mBox, [0.095, -0.092, 0.252]), 0.042, 2);
      queuePart(meshes.bevBox, M.boxAt(mBox, 0.095, -0.092, 0.248, 0.018, 0.029, 0.027), C_STL, 0.88, 0.26, T_AMB+5, 0, null, true, 'medlock');
      // Retracting brass/gold spring-loaded latch bolt (physically slides down when unlocked!)
      queuePart(meshes.bevBox, M.boxAt(mBox, 0.095, -0.092, 0.266 - lkRetract, 0.009, 0.011, 0.012), C_BRS, 0.94, 0.18, T_AMB+5, 0, null, true, 'medlock');
      // Matching steel U-strike catch bracket mounted on the moving foam lid (engages brass latch when lid is closed!)
      queuePart(meshes.bevBox, M.boxAt(hingeM, 0.178 + 0.180, -0.092, 0.008, 0.006, 0.022, 0.018), C_STL, 0.92, 0.22, T_AMB+3, 0, null, false, 'medlock');
      // Lock state LED on LY-03 body (Green = Locked safe / Red = Unlocked)
      queuePart(meshes.flatBox, M.boxAt(mBox, 0.105, -0.092, 0.248, 0.0018, 0.004, 0.004), lkRetract > 0.001 ? [1.0,0.22,0.18,1] : [0.14,0.96,0.48,1], 0.1, 0.2, T_AMB+5, 0.95, null, false, 'medlock');

      queuePart(meshes.bevBox, M.boxAt(mBox, 0.098, 0.042, 0.232, 0.020, 0.074, 0.040), C_WHT, 0.08, 0.30, T_AMB+2, 0, null, true, 'box');
      queuePart(meshes.flatBox, M.boxAt(mBox, 0.109, 0.042, 0.232, 0.002, 0.068, 0.034), [1,1,1,1], 0.05, 0.18, null, 0.82, tex.w3230, false, 'box');
      queuePart(meshes.wireW3230Prb, mBox, C_BLK, 0.08, 0.55, T_AMB+2, 0, null, false, 'box');
      queuePart(meshes.wireW3230Pwr, mBox, C_BLK, 0.08, 0.55, T_AMB+2, 0, null, false, 'box');
      // Live 0.96" Dual-Color SSD1306 OLED Status Display (27 × 27 mm dark-blue PCB + glowing pixel screen!)
      queuePart(meshes.bevBox, M.boxAt(mBox, 0.095, -0.012, 0.232, 0.008, 0.030, 0.028), [0.06,0.14,0.34,1], 0.18, 0.40, T_AMB+4, 0, null, true, 'rpi5');
      queuePart(meshes.flatBox, M.boxAt(mBox, 0.100, -0.012, 0.232, 0.002, 0.025, 0.018), [1,1,1,1], 0.05, 0.16, null, 0.90, tex.oled, false, 'rpi5');

      // 4. Exact 6-DOF Rigid 2020 Suspension + Routed Wires + 6x Bolted Motor Clamps + 6x Wheels (tilts cleanly with chassis roll!)
      const cy = Math.cos(sim.yaw), sy = Math.sin(sim.yaw);
      const crR = Math.cos(-sim.roll), srR = Math.sin(-sim.roll);
      function sidePoint(w, dLat, dz) {
        const lyR = dLat * crR - dz * srR;
        const lzR = dLat * srR + dz * crR;
        return [w.x - lyR * sy, w.y + lyR * cy, w.z + lzR];
      }

      for (let s = 0; s < 2; s++) {
        const sign = s === 0 ? 1 : -1;
        const yPivot = sign * 0.185;
        const w1 = sim.wheels[s*3], w2 = sim.wheels[s*3+1], w3 = sim.wheels[s*3+2];
        const pApex1 = M.m4Pt(chM, [ 0.060, yPivot, 0.016]);
        const pApex2 = M.m4Pt(chM, [-0.135, yPivot, 0.016]);
        const pDiffC = pDiffCorner[s];
        addPickable('suspension', pApex1, 0.07);
        addPickable('suspension', pApex2, 0.07);

        // CNC Machined Aluminum Rocker/Bogie Pivot Blocks + Real 3-Layer 608ZZ Steel Ball Bearings + M8 DIN 125 Washer, DIN 985 Nyloc & Visible M8 Thread!
        for (const px of [0.060, -0.135]) {
          queuePart(meshes.bevBox, M.boxAt(chM, px, yPivot, 0.016, 0.046, 0.034, 0.044), C_ALU, 0.88, 0.24, T_AMB+2, 0, null, true, 'suspension');
          // 608ZZ Bearing: chrome outer race (Ø22×7 mm) + dark steel dust shield (Ø17 mm) + M8 threaded axle + DIN 125 washer + DIN 985 Nyloc!
          queuePart(meshes.cyl,    M.boxAt(chM, px, yPivot+sign*0.0190, 0.016, 0.0220, 0.0220, 0.0070, Math.PI/2, 0, 0), C_STL, 0.96, 0.14, T_AMB+2, 0, null, true, 'suspension');
          queuePart(meshes.cyl,    M.boxAt(chM, px, yPivot+sign*0.0195, 0.016, 0.0170, 0.0170, 0.0072, Math.PI/2, 0, 0), [0.16,0.18,0.22,1], 0.60, 0.35, T_AMB+2, 0, null, false, 'suspension');
          queuePart(meshes.cyl,    M.boxAt(chM, px, yPivot+sign*0.0233, 0.016, 0.0160, 0.0160, 0.0016, Math.PI/2, 0, 0), C_ALU, 0.92, 0.20, T_AMB+2, 0, null, false, 'suspension');
          queuePart(meshes.hexNut, M.boxAt(chM, px, yPivot+sign*0.0275, 0.016, 0.0130, 0.0130, 0.0068, Math.PI/2, 0, 0), C_STL, 0.96, 0.14, T_AMB+2, 0, null, false, 'suspension');
          queuePart(meshes.cyl,    M.boxAt(chM, px, yPivot+sign*0.0316, 0.016, 0.0108, 0.0108, 0.0014, Math.PI/2, 0, 0), [0.12,0.44,0.88,1], 0.12, 0.45, T_AMB+2, 0, null, false, 'suspension');
          queuePart(meshes.cyl,    M.boxAt(chM, px, yPivot+sign*0.0275, 0.016, 0.0080, 0.0080, 0.0135, Math.PI/2, 0, 0), C_STL, 0.92, 0.20, T_AMB+2, 0, tex.threadM8, false, 'suspension');
        }

        // Wheel mount sits 40 mm inboard from wheel center (yMount = sign*0.240 vs yWheel = sign*0.280)
        const dIn = -sign * 0.040;
        const m1 = sidePoint(w1, dIn, 0.016);
        const m2 = sidePoint(w2, dIn, 0.016);
        const m3 = sidePoint(w3, dIn, 0.016);

        queueStrut2020(pApex1, m1, 0.021, true, 'suspension');
        queueStrut2020(pApex1, m2, 0.021, true, 'suspension');
        queueStrut2020(pApex2, sidePoint(w2, dIn - sign * 0.014, 0.016), 0.021, false, 'suspension');
        queueStrut2020(pApex2, m3, 0.021, true, 'suspension');
        queueStrut2020(pDiffC, sidePoint(w1, dIn - sign * 0.012, 0.016), 0.019, false, 'suspension');

        [w1, w2, w3].forEach((w, wi) => {
          const idx = s * 3 + wi;
          const mT = sim.temp.motors[idx];
          const isDead = P.faults.motorDead[idx];
          const expLat = sign * 0.14 * exp;
          const wx = w.x - expLat * sy, wy = w.y + expLat * cy;
          const wYawM = M.m4Mul(M.m4Mul(M.m4Trans(wx, wy, w.z), M.m4RotZ(sim.yaw)), M.m4RotX(-sim.roll));
          // 3D-Printed Dark-Grey PETG Motor Clamp Collar (with FDM layer texture + 2x M3 Stainless Clamping Bolts!)
          queuePart(meshes.bevBox, M.boxAt(wYawM, 0, dIn, 0.018, 0.034, 0.028, 0.026), [1,1,1,1], 0.06, 0.56, mT*0.65, 0, tex.petg, true, 'wheel');
          queuePart(meshes.cyl, M.boxAt(wYawM, 0, dIn, 0, 0.044, 0.044, 0.030, Math.PI/2, 0, 0), [1,1,1,1], 0.06, 0.56, mT*0.80, 0, tex.petg, true, 'wheel');
          for (const bxM of [-0.014, 0.014]) {
            queuePart(meshes.hexNut, M.boxAt(wYawM, bxM, dIn, 0.032, 0.006, 0.006, 0.004), C_STL, 0.95, 0.14, mT*0.6, 0, null, false, 'wheel');
          }
          // Real 3-Layer 626ZZ Shaft Support Bearing (chrome outer + dark steel shield + brass HEX 12mm coupler!)
          queuePart(meshes.cyl, M.boxAt(wYawM, 0, dIn+sign*0.016, 0, 0.022, 0.022, 0.008, Math.PI/2, 0, 0), C_STL, 0.96, 0.14, mT*0.75, 0, null, true, 'wheel');
          queuePart(meshes.cyl, M.boxAt(wYawM, 0, dIn+sign*0.017, 0, 0.016, 0.016, 0.0082, Math.PI/2, 0, 0), [0.16,0.18,0.22,1], 0.60, 0.35, mT*0.75, 0, null, false, 'wheel');
          queuePart(meshes.cyl, M.boxAt(wYawM, 0, dIn-sign*0.028, 0, 0.037, 0.037, 0.058, Math.PI/2, 0, 0), isDead?[0.78,0.18,0.18,1]:[0.76,0.80,0.84,1], 0.90, 0.24, mT, isDead?0.35:0, null, true, 'wheel');
          queuePart(meshes.cyl, M.boxAt(wYawM, 0, dIn-sign*0.062, 0, 0.034, 0.034, 0.014, Math.PI/2, 0, 0), C_BLK, 0.10, 0.55, mT*0.90, 0, null, true, 'wheel');
          // 6-pin JST Hall-encoder + motor power pigtail routing cleanly from motor tail cap up to 2020 strut wire!
          queuePart(meshes.bevBox, M.boxAt(wYawM, 0, dIn-sign*0.064, 0.016, 0.010, 0.009, 0.012), C_WHT, 0.12, 0.45, mT*0.70, 0, null, false, 'wheel');
          queuePart(meshes.cyl, M.boxAt(wYawM, 0, dIn-sign*0.032, 0.020, 0.005, 0.005, 0.064, Math.PI/2, 0, 0), C_BLK, 0.08, 0.55, mT*0.70, 0, null, false, 'wheel');
          queuePart(meshes.cyl, M.boxAt(wYawM, 0, dIn+sign*0.028, 0, 0.016, 0.016, 0.022, Math.PI/2, 0, 0), C_BRS, 0.94, 0.20, mT*0.70, 0, null, true, 'wheel');
          queueWheel({ x: wx, y: wy, z: w.z - (w.deflMm || 0) * 0.0005, rot: w.rot, slipping: w.slipping }, idx, sim);
        });
      }

      // 5. Real 64-Ray Raycast RPLIDAR C1 Scan + 3× HC-SR04 Near-Field Ultrasonic Bumper Scan!
      const hits = P.updateLidarScan(chM);
      const sonars = P.updateSonarScan(mDeck);
      if (viewState.showLidar) {
        for (let i = 0; i < hits.length; i++) {
          const h = hits[i];
          if (i % 4 === 0) {
            const bm = M.m4Mul(M.m4Mul(M.m4Trans((h.ox+h.hx)*0.5, (h.oy+h.hy)*0.5, h.oz), M.m4RotZ(h.worldA)), M.m4Scale(h.dist, 0.0018, 0.0018));
            queuePart(meshes.flatBox, bm, [1,0.18,0.18,1], 0, 1, null, 0.45, null, false);
          }
          if (h.hitWall) {
            queuePart(meshes.flatBox, M.boxAt(I, h.hx, h.hy, h.hz, 0.018, 0.018, 0.018), [1.0, 0.18, 0.18, 1], 0, 1, null, 1.0, null, false);
          }
        }
        // Render 3x HC-SR04 ultrasonic near-field acoustic rays & echo markers (cyan clear / amber <55cm / red <25cm!)
        for (let si = 0; si < sonars.length; si++) {
          const sn = sonars[si];
          const sCol = sn.dist < 0.25 ? [1.0, 0.20, 0.20, 1] : (sn.dist < 0.55 ? [0.98, 0.72, 0.12, 1] : [0.12, 0.86, 1.0, 1]);
          const bm = M.m4Mul(M.m4Mul(M.m4Trans((sn.ox+sn.hx)*0.5, (sn.oy+sn.hy)*0.5, sn.oz), M.m4RotZ(sn.worldA)), M.m4Scale(sn.dist, 0.0032, 0.0032));
          queuePart(meshes.flatBox, bm, sCol, 0, 1, null, 0.72, null, false);
          if (sn.hit) {
            queuePart(meshes.cyl, M.boxAt(I, sn.hx, sn.hy, sn.hz, 0.026, 0.026, 0.026), sCol, 0.1, 0.2, null, 0.95, null, false);
          }
        }
        // Render 2x Side Wall Laser ToF VL53L0X 940nm Beams (magenta clear / amber <500mm / red <250mm!)
        const sideTof = sim.sensors && sim.sensors.sideTof;
        if (sideTof) {
          for (let ti = 0; ti < sideTof.length; ti++) {
            const tf = sideTof[ti];
            const tCol = tf.dist < 0.25 ? [1.0, 0.18, 0.18, 1] : (tf.dist < 0.50 ? [0.98, 0.72, 0.12, 1] : [0.76, 0.32, 1.0, 1]);
            const wa = sim.yaw + (ti === 0 ? Math.PI * 0.5 : -Math.PI * 0.5);
            const bm = M.m4Mul(M.m4Mul(M.m4Trans((tf.ox+tf.hx)*0.5, (tf.oy+tf.hy)*0.5, tf.oz), M.m4RotZ(wa)), M.m4Scale(tf.dist, 0.0024, 0.0024));
            queuePart(meshes.flatBox, bm, tCol, 0, 1, null, 0.78, null, false);
            if (tf.hit) {
              queuePart(meshes.cyl, M.boxAt(I, tf.hx, tf.hy, tf.hz, 0.022, 0.022, 0.022), tCol, 0.1, 0.2, null, 0.98, null, false);
            }
          }
        }
      }

      // Center of Mass Marker
      if (viewState.showCom) {
        const mp = P.computeMassProps();
        const cw = M.m4Pt(chM, [mp.comX, 0, mp.comZ - C.Z_CHASSIS_NOM]);
        const gh = P.terrainHeightAt(cw[0], cw[1]);
        const cC = sim.stabilityPct < 30 ? [1,0.2,0.2,1] : [1,0.85,0.1,1];
        queuePart(meshes.cyl, M.boxAt(I, cw[0], cw[1], (cw[2]+gh)/2, 0.006, 0.006, Math.max(0.01, cw[2]-gh)), cC, 0.1, 0.4, null, 0.85, null, false);
        queuePart(meshes.bevBox, M.boxAt(I, cw[0], cw[1], cw[2], 0.028, 0.028, 0.028), cC, 0.1, 0.4, null, 0.90, null, false);
      }

      // 6. Real-Time 3D Contact Force Vectors (Normal N = Green Up, True 2D Kamm Combined Fx+Fy = Amber/Red, Climb = Cyan!)
      if (viewState.showForces) {
        for (let i = 0; i < 6; i++) {
          const w = sim.wheels[i];
          if (w.inAir) continue;
          const gz = w.z - C.R_WHEEL + 0.004;
          const nLen = Math.min(0.22, w.normalN * 0.0032);
          if (nLen > 0.012) {
            queuePart(meshes.cyl, M.boxAt(I, w.x, w.y, gz + nLen*0.5, 0.007, 0.007, nLen), [0.14,0.88,0.45,1], 0.1, 0.3, null, 0.78, null, false);
            queuePart(meshes.bevBox, M.boxAt(I, w.x, w.y, gz + nLen, 0.016, 0.016, 0.016), [0.14,0.96,0.52,1], 0.1, 0.3, null, 0.88, null, false);
          }
          // Combined 2D horizontal force vector (Fx forward + Fy lateral scrub!)
          const fHoriz = Math.hypot(w.fx, w.fy || 0);
          const tLen = Math.min(0.22, fHoriz * 0.0052);
          if (tLen > 0.012) {
            const angWorld = sim.yaw + Math.atan2(w.fy || 0, w.fx);
            const isLatHeavy = Math.abs(w.fy || 0) > Math.abs(w.fx) * 0.65;
            const tCol = w.slipping ? [0.96,0.22,0.22,1] : (isLatHeavy ? [0.96,0.38,0.82,1] : [0.98,0.68,0.12,1]);
            const fM = M.m4Mul(M.m4Trans(w.x, w.y, gz + 0.012), M.m4RotZ(angWorld));
            queuePart(meshes.cyl, M.boxAt(fM, tLen*0.5, 0, 0, 0.007, 0.007, tLen, 0, Math.PI/2, 0), tCol, 0.1, 0.3, null, 0.84, null, false);
            queuePart(meshes.bevBox, M.boxAt(fM, tLen, 0, 0, 0.016, 0.016, 0.016), tCol, 0.1, 0.3, null, 0.92, null, false);
          }
          const cLen = Math.min(0.22, w.fzClimb * 0.0048);
          if (cLen > 0.012) {
            const wYawM = M.m4Mul(M.m4Trans(w.x, w.y, w.z), M.m4RotZ(sim.yaw));
            queuePart(meshes.cyl, M.boxAt(wYawM, C.R_WHEEL*0.85, 0, cLen*0.5, 0.008, 0.008, cLen), [0.22,0.75,0.98,1], 0.1, 0.3, null, 0.85, null, false);
          }
        }
      }

      // 3D Live Physics-Coupled CFD Airflow & Aerodynamic Streamlines (SolidWorks Flow Simulation — Hotkey P!)
      if (viewState.showAirflow && !thermal) {
        const cfd = sim.cfd || { velExhL_ms: 1.2, velExhR_ms: 1.2, exhaustTempL: 26, exhaustTempR: 26, rpiFlow_m3h: 0.8, rpiExhTemp: 44, buoyancyMode: false, relWindMs: 0, relWindAng: 0 };
        const tAmbNow = wth ? wth.tAmb : T_AMB;
        function cfdTempColor(tempC) {
          // Real physical thermal colormap: Ambient (Cyan-Blue) -> +6°C (Emerald) -> +14°C (Amber) -> +24°C+ (Crimson-Orange)
          const h = M.clamp((tempC - tAmbNow) / 24.0, 0, 1);
          if (h < 0.35) {
            const f = h / 0.35;
            return [0.08 + f * 0.12, 0.68 + f * 0.26, 1.0 - f * 0.28, 1];
          }
          if (h < 0.70) {
            const f = (h - 0.35) / 0.35;
            return [0.20 + f * 0.78, 0.94 - f * 0.22, 0.72 - f * 0.60, 1];
          }
          const f = (h - 0.70) / 0.30;
          return [0.98, 0.72 - f * 0.50, 0.12 - f * 0.06, 1];
        }
        function queueFlowVec(parentM, p0, tx, ty, tz, lenS, col, withHead) {
          const tl = Math.hypot(tx, ty, tz) || 1;
          const ux = tx / tl, uy = ty / tl, uz = tz / tl;
          const rotY = Math.acos(M.clamp(uz, -1, 1));
          const rotZ = Math.atan2(uy, ux);
          queuePart(meshes.cyl, M.boxAt(parentM, p0[0], p0[1], p0[2], 0.0044, 0.0044, lenS, 0, rotY, rotZ), col, 0.1, 0.2, null, 0.92, null, false);
          if (withHead) {
            // Crisp conical 3D velocity arrowhead at leading tip of streamline packet!
            const hx = p0[0] + ux * (lenS * 0.56), hy = p0[1] + uy * (lenS * 0.56), hz = p0[2] + uz * (lenS * 0.56);
            queuePart(meshes.cone, M.boxAt(parentM, hx, hy, hz, 0.0115, 0.0115, 0.014, 0, rotY, rotZ), col, 0.1, 0.2, null, 0.96, null, false);
          }
        }

        // 1) Lower Power Bay Coupled CFD Channels (Independent L / R Velocity, Exhaust Temp & Natural Buoyancy Mode when Fans OFF!)
        const bayFlowL = M.clamp((sim.bayFanRpmL || 0) / 6500, 0, 1.15);
        const bayFlowR = M.clamp((sim.bayFanRpmR || 0) / 6500, 0, 1.15);
        if (cfd.buoyancyMode) {
          // Real Thermal Buoyancy Convection Plumes rising slowly off hot BTS7960 L/R & DC-DC when fans are OFF!
          for (const [bxP, byP, bT] of [[0.155, 0.108, sim.temp.btsL], [0.155, -0.108, sim.temp.btsR], [0.162, 0.0, (sim.temp.btsL + sim.temp.btsR) * 0.5]]) {
            const buoySpd = 0.22 + M.clamp((bT - tAmbNow) / 45.0, 0, 0.45);
            for (let pi = 0; pi < 4; pi++) {
              const u = (sim.simTime * buoySpd + pi * 0.25 + byP * 4.0) % 1.0;
              const px = bxP + Math.sin(u * 5.2 + pi) * 0.014;
              const py = byP + Math.cos(u * 4.6 + pi) * 0.014;
              const pz = -0.036 + u * 0.115;
              const colB = cfdTempColor(tAmbNow + (bT - tAmbNow) * (0.88 - u * 0.35));
              queueFlowVec(chM, [px, py, pz], Math.cos(u * 5.2 + pi) * 0.06, -Math.sin(u * 4.6 + pi) * 0.06, 0.12, 0.018, colB, pi % 2 === 0);
            }
          }
        } else if (bayFlowL > 0.03 || bayFlowR > 0.03) {
          const streams = [
            { side:  1, xIn: 0.170, yMid:  0.042, zIn:  0.016, yTgt:  0.102 },
            { side:  1, xIn: 0.148, yMid:  0.105, zIn:  0.008, yTgt:  0.102 },
            { side:  1, xIn: 0.126, yMid:  0.126, zIn: -0.002, yTgt:  0.102 },
            { side: -1, xIn: 0.170, yMid: -0.042, zIn:  0.016, yTgt: -0.102 },
            { side: -1, xIn: 0.148, yMid: -0.105, zIn:  0.008, yTgt: -0.102 },
            { side: -1, xIn: 0.126, yMid: -0.126, zIn: -0.002, yTgt: -0.102 }
          ];
          function sampleBayPt(st, u, si, chFlow) {
            if (u < 0.24) {
              const k = u / 0.24, sK = k * k * (3 - 2 * k);
              return [st.xIn - sK * 0.014, st.side * (0.242 - k * (0.242 - Math.abs(st.yMid))), st.zIn * (1 - sK) + (-0.022) * sK];
            }
            if (u < 0.74) {
              const k = (u - 0.24) / 0.50, sK = k * k * (3 - 2 * k);
              return [
                (st.xIn - 0.014) * (1 - k) + (-0.258) * k,
                st.yMid * (1 - sK) + st.yTgt * sK + Math.sin(k * Math.PI) * st.side * 0.012,
                -0.022 * (1 - sK) + 0.015 * sK + Math.sin(k * Math.PI) * 0.008
              ];
            }
            const k = (u - 0.74) / 0.26;
            const swirl = sim.simTime * (8.0 + chFlow * 12.0) * st.side + k * 7.8 + si * 1.4;
            const rad = 0.009 + k * 0.024;
            return [-0.264 - k * (0.14 + chFlow * 0.18), st.yTgt + Math.cos(swirl) * rad, 0.015 + Math.sin(swirl) * rad];
          }
          for (let si = 0; si < streams.length; si++) {
            const st = streams[si];
            const chFlow = st.side > 0 ? bayFlowL : bayFlowR;
            if (chFlow < 0.03) continue;
            const chExhT = st.side > 0 ? cfd.exhaustTempL : cfd.exhaustTempR;
            const chBtsT = st.side > 0 ? sim.temp.btsL : sim.temp.btsR;
            const spd = 0.38 + chFlow * 1.45;
            for (let pi = 0; pi < 7; pi++) {
              const u = ((sim.simTime * spd + si * 0.17 + pi / 7) % 1.0);
              const p0 = sampleBayPt(st, u, si, chFlow);
              const p1 = sampleBayPt(st, Math.min(0.998, u + 0.012), si, chFlow);
              const pM = sampleBayPt(st, Math.max(0.002, u - 0.012), si, chFlow);
              // Air enters at T_amb, absorbs heat across BTS7960/DC-DC (u in 0.22..0.68), exits at real T_exhaust!
              const heatFrac = M.clamp((u - 0.18) / 0.56, 0, 1);
              const localT = tAmbNow + heatFrac * Math.max(chExhT - tAmbNow, (chBtsT - tAmbNow) * 0.45);
              const lenS = 0.019 + chFlow * 0.019;
              queueFlowVec(chM, p0, p1[0] - pM[0], p1[1] - pM[1], p1[2] - pM[2], lenS, cfdTempColor(localT), pi % 2 === 0);
            }
          }
        }

        // 2) Upper RPi 5 Active Cooler Plume (draws cool air IN through rear cover slots -> sweeps fins -> warm exhaust UP through front slots!)
        if (pwrOn && (cfd.rpiFlow_m3h > 0.15 || sim.temp.rpi > tAmbNow + 6)) {
          const rNorm = M.clamp(cfd.rpiFlow_m3h / 3.8, 0.15, 1.15);
          const rSpd = 0.32 + rNorm * 1.15;
          for (let ri = 0; ri < 3; ri++) {
            const ry = 0.064 + ri * 0.022;
            for (let pi = 0; pi < 5; pi++) {
              const u = ((sim.simTime * rSpd + ri * 0.29 + pi / 5) % 1.0);
              function rpiPt(t) {
                if (t < 0.42) {
                  const k = t / 0.42, sK = k * k * (3 - 2 * k);
                  return [0.120 + sK * 0.010, ry, 0.195 - k * 0.103];
                }
                const k = (t - 0.42) / 0.58, sK = k * k * (3 - 2 * k);
                return [0.130 + sK * 0.052, ry + Math.sin(k * Math.PI) * 0.008, 0.092 + k * 0.122];
              }
              const p0 = rpiPt(u), p1 = rpiPt(Math.min(0.996, u + 0.016)), pM = rpiPt(Math.max(0.004, u - 0.016));
              const localT = tAmbNow + M.clamp((u - 0.32) / 0.55, 0, 1) * Math.max(cfd.rpiExhTemp - tAmbNow, (sim.temp.rpi - tAmbNow) * 0.55);
              queueFlowVec(mDeck, p0, p1[0] - pM[0], p1[1] - pM[1], p1[2] - pM[2], 0.018 + rNorm * 0.010, cfdTempColor(localT), pi % 2 === 0);
            }
          }
        }

        // 3) External Aerodynamic Slipstream + Bluff-Body Potential Deflection over the 14L Medical Box (Active in Wind OR when Driving!)
        if (cfd.relWindMs > 0.18) {
          const wAng = cfd.relWindAng;
          const cW = Math.cos(wAng), sW = Math.sin(wAng);
          const wSpd = Math.min(2.4, 0.35 + cfd.relWindMs * 0.18);
          for (let wi = 0; wi < 7; wi++) {
            const latOff = (wi - 3) * 0.135;
            const zBase = 0.16 + (wi % 3) * 0.10;
            for (let pi = 0; pi < 3; pi++) {
              const u = (((sim.simTime * wSpd + wi * 0.21 + pi / 3) % 1.0) - 0.5) * 1.65;
              function windPt(sPos) {
                // Smooth potential-flow deflection ARCHING OVER & AROUND the 14L medical box (zero clipping through box!)
                const boxProx = Math.exp(-(sPos * sPos) / 0.095 - (latOff * latOff) / 0.052);
                const wakeWave = sPos > 0.15 ? Math.sin(sPos * 14.0 - sim.simTime * 11.0 + wi) * 0.032 * Math.exp(-(sPos - 0.15) * 2.2) : 0;
                const dLat = latOff + Math.sign(latOff || (wi % 2 ? 1 : -1)) * boxProx * 0.11 + wakeWave;
                const dZ = zBase + boxProx * 0.22 + Math.abs(wakeWave) * 0.4;
                return [sim.x + cW * sPos - sW * dLat, sim.y + sW * sPos + cW * dLat, sim.z + dZ];
              }
              const p0 = windPt(u), p1 = windPt(u + 0.03), pM = windPt(u - 0.03);
              const wakeCol = u > 0.18 ? [0.36, 0.78, 1.0, 1] : [0.52, 0.90, 1.0, 1];
              queueFlowVec(I, p0, p1[0] - pM[0], p1[1] - pM[1], p1[2] - pM[2], 0.085, wakeCol, pi === 0);
            }
          }
        }
      }

      // 3D Live Weather Precipitation Particles (Falling Slanted Rain Streaks & Drifting Alpine Snowflakes!)
      if (!thermal && (cfg.weather === 'rain' || cfg.weather === 'snow')) {
        const isR = cfg.weather === 'rain';
        const cnt = isR ? 54 : 64;
        const fallSpd = isR ? 4.8 : 0.72;
        const boxH = 2.6;
        for (let pi = 0; pi < cnt; pi++) {
          const sx = Math.sin(pi * 19.37 + 1.1) * 2.4;
          const sy = Math.cos(pi * 31.73 + 2.4) * 2.2;
          const drift = isR ? 0.25 : Math.sin(sim.simTime * 1.4 + pi * 1.7) * 0.35;
          const pz = boxH - (((sim.simTime * fallSpd + pi * 0.37) % boxH) + boxH) % boxH;
          const px = sim.x + sx + (isR ? (boxH - pz) * 0.14 : drift);
          const py = sim.y + sy + (isR ? 0 : Math.cos(sim.simTime * 1.1 + pi) * 0.22);
          if (isR) {
            queuePart(meshes.flatBox, M.boxAt(I, px, py, sim.z + pz - 0.15, 0.005, 0.005, 0.22, 0, 0.16, 0), [0.68,0.84,0.98,1], 0.1, 0.2, null, 0.45, null, false);
          } else {
            queuePart(meshes.flatBox, M.boxAt(I, px, py, sim.z + pz - 0.15, 0.022, 0.022, 0.006, sim.simTime + pi, pi * 0.7, sim.simTime * 0.6), [0.96,0.98,1.0,1], 0.05, 0.4, null, 0.65, null, false);
          }
        }
      }
    }

    function stepCamera(dt) {
      const a = 1 - Math.exp(-Math.min(0.05, dt || 0.016) * 18.0);
      viewState.yaw   += (viewState.targetYaw   - viewState.yaw)   * a;
      viewState.pitch += (viewState.targetPitch - viewState.pitch) * a;
      viewState.dist  += (viewState.targetDist  - viewState.dist)  * a;
      viewState.panX  += (viewState.targetPanX  - viewState.panX)  * a;
      viewState.panY  += (viewState.targetPanY  - viewState.panY)  * a;
      viewState.panZ  += (viewState.targetPanZ  - viewState.panZ)  * a;
    }

    function setView(opts) {
      if (!opts) return;
      if (opts.camMode) viewState.camMode = opts.camMode;
      if (opts.yaw !== undefined) {
        // Choose shortest angular path so smooth camera transitions never spin the long way around!
        viewState.targetYaw = viewState.yaw + M.wrapAngle(opts.yaw - viewState.yaw);
      }
      if (opts.pitch !== undefined) viewState.targetPitch = M.clamp(opts.pitch, -1.46, 1.50);
      if (opts.dist !== undefined)  viewState.targetDist  = M.clamp(opts.dist, 0.14, 6.5);
      if (opts.panX !== undefined)  viewState.targetPanX  = M.clamp(opts.panX, -0.55, 0.55);
      if (opts.panY !== undefined)  viewState.targetPanY  = M.clamp(opts.panY, -0.55, 0.55);
      if (opts.panZ !== undefined)  viewState.targetPanZ  = M.clamp(opts.panZ, -0.28, 0.58);
      if (opts.resetPan) {
        viewState.targetPanX = 0; viewState.targetPanY = 0; viewState.targetPanZ = 0;
      }
      if (opts.instant) {
        viewState.yaw = viewState.targetYaw; viewState.pitch = viewState.targetPitch; viewState.dist = viewState.targetDist;
        viewState.panX = viewState.targetPanX; viewState.panY = viewState.targetPanY; viewState.panZ = viewState.targetPanZ;
      }
    }

    function panByScreen(dxPx, dyPx) {
      if (!lastCam || viewState.camMode === 'fpv') return;
      const sim = MB.Physics.sim;
      const chM = M.chassisMatrix(sim.x, sim.y, sim.z, sim.yaw, sim.pitch, sim.roll);
      // Camera forward, right, and true screen-up vectors in world space
      let fx = lastCam.target[0] - lastCam.eye[0];
      let fy = lastCam.target[1] - lastCam.eye[1];
      let fz = lastCam.target[2] - lastCam.eye[2];
      const fl = Math.hypot(fx, fy, fz) || 1;
      fx /= fl; fy /= fl; fz /= fl;
      let rx = fy, ry = -fx, rz = 0;
      let rl = Math.hypot(rx, ry);
      if (rl < 1e-4) { rx = 1; ry = 0; rl = 1; }
      rx /= rl; ry /= rl;
      const ux = ry * fz - rz * fy;
      const uy = rz * fx - rx * fz;
      const uz = rx * fy - ry * fx;

      // Scale pan sensitivity smoothly with camera distance (millimeter precision inside bay!)
      const scale = Math.max(0.00028, viewState.dist * 0.00175);
      const wdx = (-dxPx * rx + dyPx * ux) * scale;
      const wdy = (-dxPx * ry + dyPx * uy) * scale;
      const wdz = (-dxPx * rz + dyPx * uz) * scale;

      // Project world pan delta into robot-local chassis coordinates (transpose of upper 3x3 of chM)
      const ldx = chM[0] * wdx + chM[1] * wdy + chM[2] * wdz;
      const ldy = chM[4] * wdx + chM[5] * wdy + chM[6] * wdz;
      const ldz = chM[8] * wdx + chM[9] * wdy + chM[10] * wdz;

      viewState.targetPanX = M.clamp(viewState.targetPanX + ldx, -0.55, 0.55);
      viewState.targetPanY = M.clamp(viewState.targetPanY + ldy, -0.55, 0.55);
      viewState.targetPanZ = M.clamp(viewState.targetPanZ + ldz, -0.28, 0.58);
    }

    function focusPart(partId, customDist) {
      if (!partId) return false;
      let best = null;
      for (let i = 0; i < pickables.length; i++) {
        const pk = pickables[i];
        if (pk.id === partId && (!best || pk.priority >= best.priority)) best = pk;
      }
      if (!best) return false;
      const sim = MB.Physics.sim;
      const chM = M.chassisMatrix(sim.x, sim.y, sim.z, sim.yaw, sim.pitch, sim.roll);
      const invCh = M.m4Inv(chM);
      const lp = M.m4Pt(invCh, best.c);
      if (viewState.camMode === 'fpv') viewState.camMode = 'orbit';
      // Offset relative to current mode's base anchor so target lands directly on the clicked component!
      let baseX = 0.0, baseY = 0.0, baseZ = 0.12;
      if (viewState.camMode === 'bay') { baseX = 0.02; baseY = 0.0; baseZ = -0.01; }
      else if (viewState.camMode === 'box') { baseX = -0.085; baseY = 0.0; baseZ = 0.22; }
      else if (viewState.camMode === 'chase') { baseX = 0.16; baseY = 0.0; baseZ = 0.14; }
      else if (viewState.camMode === 'wheel') {
        const w = sim.wheels[0];
        const wl = M.m4Pt(invCh, [w.x, w.y, w.z + 0.02]);
        baseX = wl[0]; baseY = wl[1]; baseZ = wl[2];
      }
      const dTgt = customDist !== undefined ? customDist : M.clamp(best.r * 5.6, 0.26, 0.92);
      setView({
        panX: lp[0] - baseX,
        panY: lp[1] - baseY,
        panZ: lp[2] - baseZ,
        dist: dTgt
      });
      return true;
    }

    function computeCamera() {
      const sim = MB.Physics.sim;
      const chM = M.chassisMatrix(sim.x, sim.y, sim.z, sim.yaw, sim.pitch, sim.roll);
      const px = viewState.panX, py = viewState.panY, pz = viewState.panZ;
      // Gently widen FOV when diving right inside the power bay (dist < 0.48 m) so internal modules feel spacious!
      const closeBoost = M.clamp((0.48 - viewState.dist) / 0.34, 0, 1) * 0.15;

      if (viewState.camMode === 'fpv') {
        // First-person view directly from Logitech C270 webcam on the mast!
        const eye = M.m4Pt(chM, [0.235, -0.055, 0.348]);
        const target = M.m4Pt(chM, [1.45, -0.055, 0.18]);
        return { eye, target, fov: 0.92 };
      }
      if (viewState.camMode === 'wheel') {
        const w = sim.wheels[0];
        const panW = [
          chM[0]*px + chM[4]*py + chM[8]*pz,
          chM[1]*px + chM[5]*py + chM[9]*pz,
          chM[2]*px + chM[6]*py + chM[10]*pz
        ];
        const target = [w.x + panW[0], w.y + panW[1], w.z + 0.02 + panW[2]];
        const ang = sim.yaw + viewState.yaw;
        const eye = [
          target[0] + viewState.dist * Math.cos(viewState.pitch) * Math.cos(ang),
          target[1] + viewState.dist * Math.cos(viewState.pitch) * Math.sin(ang),
          target[2] + viewState.dist * Math.sin(viewState.pitch)
        ];
        return { eye, target, fov: 0.62 + closeBoost };
      }
      if (viewState.camMode === 'bay') {
        const target = M.m4Pt(chM, [0.02 + px, 0.0 + py, -0.01 + pz]);
        const ang = sim.yaw + viewState.yaw;
        const eye = [
          target[0] + viewState.dist * Math.cos(viewState.pitch) * Math.cos(ang),
          target[1] + viewState.dist * Math.cos(viewState.pitch) * Math.sin(ang),
          target[2] + viewState.dist * Math.sin(viewState.pitch)
        ];
        return { eye, target, fov: 0.62 + closeBoost };
      }
      if (viewState.camMode === 'box') {
        const target = M.m4Pt(chM, [-0.085 + px, 0.0 + py, 0.22 + pz]);
        const ang = sim.yaw + viewState.yaw;
        const eye = [
          target[0] + viewState.dist * Math.cos(viewState.pitch) * Math.cos(ang),
          target[1] + viewState.dist * Math.cos(viewState.pitch) * Math.sin(ang),
          target[2] + viewState.dist * Math.sin(viewState.pitch)
        ];
        return { eye, target, fov: 0.62 + closeBoost };
      }
      if (viewState.camMode === 'chase') {
        // 3rd-person follow cam behind robot with full 360° × ±85° CAD orbit (can smoothly look underneath & zoom inside!)
        const diff = M.wrapAngle(sim.yaw - viewState.smoothChaseYaw);
        viewState.smoothChaseYaw = M.wrapAngle(viewState.smoothChaseYaw + diff * 0.09);
        const target = M.m4Pt(chM, [0.16 + px, 0.0 + py, 0.14 + pz]);
        const ang = viewState.smoothChaseYaw + Math.PI + viewState.yaw;
        const eye = [
          target[0] + viewState.dist * Math.cos(viewState.pitch) * Math.cos(ang),
          target[1] + viewState.dist * Math.cos(viewState.pitch) * Math.sin(ang),
          target[2] + viewState.dist * Math.sin(viewState.pitch)
        ];
        return { eye, target, fov: 0.68 + closeBoost };
      }
      // Studio CAD Orbit centered on robot (+ robot-local 3D pan offset, full underside + interior zoom!)
      const target = M.m4Pt(chM, [0.0 + px, 0.0 + py, 0.12 + pz]);
      const eye = [
        target[0] + viewState.dist * Math.cos(viewState.pitch) * Math.cos(viewState.yaw),
        target[1] + viewState.dist * Math.cos(viewState.pitch) * Math.sin(viewState.yaw),
        target[2] + viewState.dist * Math.sin(viewState.pitch)
      ];
      return { eye, target, fov: 0.64 + closeBoost };
    }

    function renderFrame(dt) {
      const sim = MB.Physics.sim;
      const hw = MB.Physics.hw || { mainPower: true, estopPressed: false, chargerPlugged: false };
      assets.updateThermometerTex(sim.temp.boxCold);
      assets.updateOledTex(sim, !hw.mainPower);
      assets.updateVoltLedTex(sim.voltage, MB.Physics.faults.fuseBlown, !hw.mainPower, hw.estopPressed, hw.chargerPlugged);
      if (MB.Physics.cfg.obsType === 'dyno') assets.updateDynoScreenTex(sim.dyno, MB.Physics.cfg.dynoLoadPct);

      stepCamera(dt);
      const cam = computeCamera();
      lastCam = cam;
      const floorZ = (MB.Physics.cfg.obsType === 'field') ? MB.Physics.fieldHeightAt(sim.x, sim.y) : 0.0;
      const underGround = (viewState.camMode !== 'fpv') && (cam.eye[2] < floorZ + 0.022);
      viewState.underGround = underGround;

      buildDrawQueue(underGround);

      const lightDir = [0.52, 0.42, 0.88];
      const lightCenter = [sim.x + 0.15, sim.y, 0.15];
      const lightEye = [lightCenter[0] + lightDir[0]*3.4, lightCenter[1] + lightDir[1]*3.4, lightCenter[2] + lightDir[2]*3.4];
      const lightVP = M.m4Mul(M.m4Ortho(-2.2, 2.2, -2.0, 2.0, 0.4, 8.5), M.m4LookAt(lightEye, lightCenter, [0, 0, 1]));

      // PASS 1: 2048x2048 Shadow Map
      if (!viewState.thermalView) {
        gl.bindFramebuffer(gl.FRAMEBUFFER, shadowFBO);
        gl.viewport(0, 0, SH_SIZE, SH_SIZE);
        gl.clearColor(1, 1, 1, 1);
        gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
        gl.enable(gl.DEPTH_TEST);
        gl.useProgram(progShadow);
        gl.uniformMatrix4fv(locS.uLightVP, false, lightVP);
        for (let i = 0; i < drawQueue.length; i++) {
          const it = drawQueue[i];
          if (!it.castShadow) continue;
          gl.bindBuffer(gl.ARRAY_BUFFER, it.mesh.vb);
          gl.enableVertexAttribArray(locS.aPos);
          gl.vertexAttribPointer(locS.aPos, 3, gl.FLOAT, false, 0, 0);
          gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, it.mesh.ib);
          gl.uniformMatrix4fv(locS.uModel, false, it.modelMat);
          gl.drawElements(gl.TRIANGLES, it.mesh.count, gl.UNSIGNED_SHORT, 0);
        }
        gl.bindFramebuffer(gl.FRAMEBUFFER, null);
      }

      // PASS 2: Main Fullscreen PBR Scene
      const dpr = Math.min(2, window.devicePixelRatio || 1);
      const rect = canvas.getBoundingClientRect();
      const w = Math.max(1, Math.round(rect.width * dpr));
      const h = Math.max(1, Math.round(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
      gl.viewport(0, 0, w, h);

      const wth = MB.Physics.getWeather ? MB.Physics.getWeather() : { id: 'sun', fogDens: 0 };
      const isField = MB.Physics.cfg.obsType === 'field';
      let sky = viewState.lightTheme ? [0.86, 0.89, 0.93] : [0.08, 0.10, 0.14];
      let fogDens = 0.0;
      let ambMul = 1.0;
      let headOn = 0.0;
      if (!viewState.thermalView) {
        if (wth.id === 'sun') {
          if (isField) { sky = [0.56, 0.75, 0.92]; fogDens = 0.028; ambMul = 1.06; }
        } else if (wth.id === 'rain') {
          sky = [0.24, 0.31, 0.40]; fogDens = 0.105; ambMul = 0.70;
        } else if (wth.id === 'fog') {
          sky = [0.66, 0.72, 0.78]; fogDens = 0.27; ambMul = 0.80; headOn = hw.mainPower ? 0.55 : 0.0;
        } else if (wth.id === 'snow') {
          sky = [0.76, 0.83, 0.90]; fogDens = 0.125; ambMul = 0.94;
        } else if (wth.id === 'night') {
          sky = [0.025, 0.040, 0.085]; fogDens = 0.095; ambMul = 0.22; headOn = hw.mainPower ? 1.0 : 0.0;
        }
        if (hw.headlights === 'on') headOn = hw.mainPower ? Math.max(headOn, 0.85) : 0.0;
        else if (hw.headlights === 'off') headOn = 0.0;
      }

      if (viewState.thermalView) gl.clearColor(0.03, 0.04, 0.11, 1);
      else gl.clearColor(sky[0], sky[1], sky[2], 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.useProgram(progPBR);

      const nearClip = Math.max(0.008, Math.min(0.04, viewState.dist * 0.045));
      lastProjM = M.m4Persp(cam.fov, w / Math.max(1, h), nearClip, 36.0);
      lastViewM = M.m4LookAt(cam.eye, cam.target, [0, 0, 1]);

      const chHeadM = M.chassisMatrix(sim.x, sim.y, sim.z, sim.yaw, sim.pitch, sim.roll);
      const headPos = M.m4Pt(chHeadM, [0.245, -0.055, 0.345]);
      const headTgt = M.m4Pt(chHeadM, [1.45, -0.055, 0.02]);
      const headDir = [headTgt[0] - headPos[0], headTgt[1] - headPos[1], headTgt[2] - headPos[2]];

      gl.uniformMatrix4fv(locP.uProj, false, lastProjM);
      gl.uniformMatrix4fv(locP.uView, false, lastViewM);
      gl.uniformMatrix4fv(locP.uLightVP, false, lightVP);
      gl.uniform3fv(locP.uCamPos, cam.eye);
      gl.uniform3fv(locP.uLightDir, lightDir);
      gl.uniform3fv(locP.uFogColor, sky);
      gl.uniform1f(locP.uFogDensity, viewState.thermalView ? 0.0 : fogDens);
      gl.uniform1f(locP.uAmbMul, viewState.thermalView ? 1.0 : ambMul);
      gl.uniform3fv(locP.uHeadPos, headPos);
      gl.uniform3fv(locP.uHeadDir, headDir);
      gl.uniform1f(locP.uHeadOn, viewState.thermalView ? 0.0 : headOn);
      gl.uniform1f(locP.uThermal, viewState.thermalView ? 1.0 : 0.0);
      gl.activeTexture(gl.TEXTURE1);
      gl.bindTexture(gl.TEXTURE_2D, shadowTex);
      gl.uniform1i(locP.uShadowMap, 1);

      for (let i = 0; i < drawQueue.length; i++) {
        const it = drawQueue[i];
        let col = it.color, em = it.emissive, texture = it.tex;
        if (viewState.thermalView && it.tempC !== null) {
          col = tempToFlirRGB(it.tempC);
          em = M.clamp((it.tempC - 20) / 85, 0.25, 0.85);
          texture = null;
        } else if (!viewState.thermalView && it.tempC !== null && it.tempC > 62) {
          const g = Math.min(0.45, (it.tempC - 62) / 70);
          col = [Math.min(1, col[0] + g), col[1]*(1 - g*0.4), col[2]*(1 - g*0.6), 1];
          em = Math.max(em, g * 0.45);
        }
        gl.bindBuffer(gl.ARRAY_BUFFER, it.mesh.vb); gl.enableVertexAttribArray(locP.aPos); gl.vertexAttribPointer(locP.aPos, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, it.mesh.nb); gl.enableVertexAttribArray(locP.aNorm); gl.vertexAttribPointer(locP.aNorm, 3, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ARRAY_BUFFER, it.mesh.ub); gl.enableVertexAttribArray(locP.aUv); gl.vertexAttribPointer(locP.aUv, 2, gl.FLOAT, false, 0, 0);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, it.mesh.ib);
        gl.uniformMatrix4fv(locP.uModel, false, it.modelMat);
        gl.uniformMatrix3fv(locP.uNormMat, false, M.m4NormalMat3(it.modelMat));
        gl.uniform4fv(locP.uColor, col);
        gl.uniform1f(locP.uMetal, it.metal);
        gl.uniform1f(locP.uRough, it.rough);
        gl.uniform1f(locP.uEmissive, em);
        gl.uniform1f(locP.uHighlight, (viewState.selectedPartId && it.partId === viewState.selectedPartId) ? 1.0 : 0.0);
        if (texture) {
          gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, texture);
          gl.uniform1i(locP.uTex, 0); gl.uniform1f(locP.uUseTex, 1.0);
        } else {
          gl.uniform1f(locP.uUseTex, 0.0);
        }
        gl.drawElements(gl.TRIANGLES, it.mesh.count, gl.UNSIGNED_SHORT, 0);
      }
    }

    function pickPartAt(clientX, clientY) {
      if (!lastProjM || !lastViewM) return null;
      const rect = canvas.getBoundingClientRect();
      const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
      const invVP = M.m4Inv(M.m4Mul(lastProjM, lastViewM));
      function unproj(zNdc) {
        const x = invVP[0]*ndcX + invVP[4]*ndcY + invVP[8]*zNdc + invVP[12];
        const y = invVP[1]*ndcX + invVP[5]*ndcY + invVP[9]*zNdc + invVP[13];
        const z = invVP[2]*ndcX + invVP[6]*ndcY + invVP[10]*zNdc + invVP[14];
        const w = invVP[3]*ndcX + invVP[7]*ndcY + invVP[11]*zNdc + invVP[15] || 1;
        return [x/w, y/w, z/w];
      }
      const p0 = unproj(-1), p1 = unproj(1);
      let dx = p1[0]-p0[0], dy = p1[1]-p0[1], dz = p1[2]-p0[2];
      const dl = Math.hypot(dx, dy, dz) || 1;
      dx /= dl; dy /= dl; dz /= dl;

      let bestId = null, bestPri = -1, bestT = 1e9;
      for (let i = 0; i < pickables.length; i++) {
        const pk = pickables[i];
        const ocx = p0[0]-pk.c[0], ocy = p0[1]-pk.c[1], ocz = p0[2]-pk.c[2];
        const b = ocx*dx + ocy*dy + ocz*dz;
        const c = ocx*ocx + ocy*ocy + ocz*ocz - pk.r*pk.r;
        const disc = b*b - c;
        if (disc >= 0) {
          const t = -b - Math.sqrt(disc);
          if (t > 0 && (pk.priority > bestPri || (pk.priority === bestPri && t < bestT))) {
            bestPri = pk.priority;
            bestT = t;
            bestId = pk.id;
          }
        }
      }
      viewState.selectedPartId = bestId;
      return bestId;
    }

    function pickFloorAt(clientX, clientY) {
      if (!lastProjM || !lastViewM) return null;
      const rect = canvas.getBoundingClientRect();
      const ndcX = ((clientX - rect.left) / rect.width) * 2 - 1;
      const ndcY = 1 - ((clientY - rect.top) / rect.height) * 2;
      const invVP = M.m4Inv(M.m4Mul(lastProjM, lastViewM));
      function unproj(zNdc) {
        const x = invVP[0]*ndcX + invVP[4]*ndcY + invVP[8]*zNdc + invVP[12];
        const y = invVP[1]*ndcX + invVP[5]*ndcY + invVP[9]*zNdc + invVP[13];
        const z = invVP[2]*ndcX + invVP[6]*ndcY + invVP[10]*zNdc + invVP[14];
        const w = invVP[3]*ndcX + invVP[7]*ndcY + invVP[11]*zNdc + invVP[15] || 1;
        return [x/w, y/w, z/w];
      }
      const p0 = unproj(-1), p1 = unproj(1);
      const dz = p1[2] - p0[2];
      if (Math.abs(dz) < 1e-5) return null;
      const t = (0.0 - p0[2]) / dz;
      if (t <= 0) return null;
      return { x: p0[0] + (p1[0] - p0[0]) * t, y: p0[1] + (p1[1] - p0[1]) * t };
    }

    function projectWorldToScreen(pt) {
      if (!lastProjM || !lastViewM) return null;
      const vp = M.m4Mul(lastProjM, lastViewM);
      const x = vp[0]*pt[0] + vp[4]*pt[1] + vp[8]*pt[2] + vp[12];
      const y = vp[1]*pt[0] + vp[5]*pt[1] + vp[9]*pt[2] + vp[13];
      const z = vp[2]*pt[0] + vp[6]*pt[1] + vp[10]*pt[2] + vp[14];
      const w = vp[3]*pt[0] + vp[7]*pt[1] + vp[11]*pt[2] + vp[15];
      if (w <= 0.05) return null;
      const rect = canvas.getBoundingClientRect();
      return {
        x: ((x / w) * 0.5 + 0.5) * rect.width,
        y: (0.5 - (y / w) * 0.5) * rect.height,
        ndcZ: z / w
      };
    }

    function getRobotViewMat() {
      if (!lastViewM) return null;
      const sim = MB.Physics.sim;
      const chRot = M.chassisMatrix(0, 0, 0, sim.yaw, sim.pitch, sim.roll);
      return M.m4Mul(lastViewM, chRot);
    }

    return { viewState, renderFrame, setView, panByScreen, focusPart, getRobotViewMat, pickPartAt, pickFloorAt, projectWorldToScreen };
  }

  MB.Renderer = { createRenderer };
})(window.MedBot);
