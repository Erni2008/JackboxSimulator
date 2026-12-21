import {costume} from './costume';
import {bakeOcclusion} from './occlusion';
import {articulate} from './stride';
import {scarf} from './scarves';
import {patina} from './patina';
import {tailor} from './proportions';
import {refine} from './sculpt';
import {fittings} from './regalia';
import * as THREE from 'three';

// Soften triangulation on curved areas without moving UVs or vertices.
// Reject neighbours across sharp creases, and keep the original sculpt in the blend.
function softenNormals(g: THREE.BufferGeometry) {
  const index = g.index;
  if (!index) return;
  const n = g.attributes.normal;
  const sums = new Float32Array(n.count * 3);
  const a = new THREE.Vector3(), b = new THREE.Vector3();
  for (let i=0; i<index.count; i+=3) {
    for (let j=0; j<3; j++) {
      const u=index.getX(i+j), v=index.getX(i+(j+1)%3);
      a.fromBufferAttribute(n,u);
      b.fromBufferAttribute(n,v);
      const w=THREE.MathUtils.smoothstep(a.dot(b),.52,.88);
      for (let k=0;k<3;k++) {
        sums[u*3+k]+=w*b.getComponent(k);
        sums[v*3+k]+=w*a.getComponent(k);
      }
    }
  }
  for(let i=0;i<n.count;i++){
    a.fromBufferAttribute(n,i);
    b.fromArray(sums,i*3);
    if(b.lengthSq()>0) a.lerp(b.normalize(),.56).normalize();
    n.setXYZ(i,a.x,a.y,a.z);
  }
  n.needsUpdate=true;
}

// Emission only on the painted highlights in a narrow region of the face.
// Heights in bind pose follow the skeleton through skinning.
const highlights:Record<string,[number,number,number,number]>={
  pumpkin:[1.04,.18,.2,1.35], ghost:[1.22,.10,.08,1.5],
  zombie:[1.22,.125,.11,.82], voodoo:[1.06,.14,.17,.44],
  skeleton:[1.22,.11,.12,.55], dracula:[1.27,.09,.11,.45],
  plague_doctor:[1.12,.10,.08,.37], puppeteer:[1.25,.12,.09,.52]
};

// Shared by all clones of a GLB. Keep feet, joint centres and collision volumes intact.
const prepared = new WeakSet<THREE.BufferGeometry>();
export function dressRunner(root: THREE.Object3D, character: string, close=false, clips:THREE.AnimationClip[]=[]) {
  const skins:THREE.SkinnedMesh[]=[];
  root.traverse(node => {
    const mesh = node as THREE.SkinnedMesh;
    if (!mesh.isSkinnedMesh) return;
    skins.push(mesh);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    const geometry = mesh.geometry;
    if (prepared.has(geometry)) return;
    prepared.add(geometry);
    const mat = mesh.material as THREE.MeshStandardMaterial;
    const {position, normal, skinIndex, skinWeight} = geometry.attributes;
    const bones = mesh.skeleton?.bones;
    if (bones && skinIndex && skinWeight) {
      const [eye,height,front,intensity] = highlights[character] ?? [0,1,1,0];
      const head = bones.findIndex(b => b.name === 'head');
      const torso = bones.findIndex(b => b.name === 'spine');
      const colors = new Uint8Array(position.count * 3);
      const volume = character === 'pumpkin' || character === 'ghost' ? .055 : .10;
      for (let i=0; i<position.count; i++) {
        if(head>=0 && (character==='voodoo'||character==='pumpkin')){
          const rigid=character==='voodoo' ? THREE.MathUtils.smoothstep(position.getY(i),.64,.706) : THREE.MathUtils.smoothstep(position.getY(i),.745,.845);
          if(rigid>0){
            let slot=0;
            for(let j=0;j<4;j++){
              if(skinIndex.getComponent(i,j)===head){slot=j;break;}
              if(skinWeight.getComponent(i,j)<skinWeight.getComponent(i,slot))slot=j;
            }
            skinIndex.setComponent(i,slot,head);
            for(let j=0;j<4;j++)skinWeight.setComponent(i,j,skinWeight.getComponent(i,j)*(1-rigid)+(j===slot?rigid:0));
          }
        }
        let scale = 1;
        for (let j=0; j<4; j++) {
          const bone = skinIndex.getComponent(i,j);
          scale += skinWeight.getComponent(i,j) * (bone === head ? volume : bone === torso ? .045 : 0);
        }
        position.setXYZ(i,position.getX(i)*scale,position.getY(i),position.getZ(i)*scale);
        const ny = normal.getY(i);
        const inv = 1 / Math.hypot(normal.getX(i),ny*scale,normal.getZ(i));
        normal.setXYZ(i,normal.getX(i)*inv,ny*scale*inv,normal.getZ(i)*inv);
        // Soft occlusion beneath chins, sleeves and boots, baked once in bind pose.
        const shade = Math.min(1,.93 + .14*ny + .05*Math.min(1,position.getY(i)));
        const mask = (1-THREE.MathUtils.smoothstep(Math.abs(position.getY(i)-eye),height*.62,height))
          * THREE.MathUtils.smoothstep(position.getZ(i),front*.45,front);
        colors[i*3]=Math.round(255*shade);
        colors[i*3+1]=Math.round(127*intensity*mask);
        colors[i*3+2]=Math.round(255*mask);
      }
      softenNormals(geometry);
      bakeOcclusion(geometry,colors);
      geometry.setAttribute('color',new THREE.BufferAttribute(colors,3,true));
      geometry.computeBoundingSphere();
      mat.vertexColors = true;
    }
    mat.roughness = character === 'skeleton' ? .43 : character === 'pumpkin' ? .51 : .73;
    mat.envMapIntensity = .65;
    mat.emissive.setRGB(1,1,1);
    mat.emissiveMap = null;
    mat.emissiveIntensity = 0;
    if (mat.map) {
      mat.map.anisotropy=4;
      // Reuse the painted relief at close range. Mip filtering suppresses fine
      // relief on distant runners without allocating another texture.
      mat.bumpMap=mat.map;
      mat.bumpScale=character==='ghost' ? .055 : .18;
    }
    // Velvet edge lighting inside the existing skinned pass, no outline mesh.
    mat.onBeforeCompile = shader => {
      shader.uniforms.uPatina={value:patina()};
      shader.uniforms.uFabric={value:character==='voodoo'||character==='ghost'?1:character==='skeleton'||character==='zombie'?0:.55};
      shader.vertexShader='varying float vHeight; varying float vHood; varying vec2 vThread;\n'+shader.vertexShader.replace('#include <begin_vertex>', `
        #include <begin_vertex>
        vHeight=position.y;
        vThread=vec2(position.x+.58*position.z+position.y,position.x-.68*position.z-position.y)*405.;
        vHood=smoothstep(.70,.90,position.y);
      `);
      shader.fragmentShader = 'uniform sampler2D uPatina; uniform float uFabric; varying float vHeight; varying float vHood; varying vec2 vThread;\n'+shader.fragmentShader
        .replace('#include <color_fragment>', `
          #ifdef USE_COLOR
            vec3 grain=texture2D(uPatina,vThread*.0047).rgb-.5;
            float cloth=mix(uFabric,step(.5,uFabric),1.-vHood);
            float wear=dot(grain,vec3(.39,.46,.58));
            // Fade the weave before individual threads become subpixel.
            vec2 footprint=fwidth(vThread);
            float detail=cloth*(1.-smoothstep(1.,3.,max(footprint.x,footprint.y)));
            diffuseColor.rgb*=1.+detail*.18*sin(vThread.x)*sin(vThread.y);
            float luma=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
            // Compress highlights from the original painted atlas.
            vec3 pigment=mix(diffuseColor.rgb,vec3(luma),.30);
            pigment*=1.08/(.94+.72*luma);
            float mud=(1.-smoothstep(.0,.32,vHeight+grain.r*.12))*.55;
            diffuseColor.rgb=mix(pigment,pigment*vec3(.39,.32,.24),mud)*vColor.r*(1.+wear);
            float relief=wear*.18+detail*.043*sin(vThread.x)*sin(vThread.y);
          #endif
        `)
        .replace('#include <roughnessmap_fragment>', `
          #include <roughnessmap_fragment>
          #ifdef USE_COLOR
            float polish=smoothstep(.08,.55,luma);
            roughnessFactor=mix(roughnessFactor,.88,cloth)+.22*grain.g-.21*mud;
            roughnessFactor=clamp(roughnessFactor+.09-.17*polish,.39,.94);
          #endif
        `)
        .replace('#include <normal_fragment_maps>', `
          #include <normal_fragment_maps>
          #ifdef USE_COLOR
            vec3 slope=vec3(dFdx(relief),dFdy(relief),0.);
            normal=normalize(normal-slope+normal*dot(normal,slope));
          #endif
        `)
        .replace('#include <opaque_fragment>', `
        outgoingLight += diffuseColor.rgb * .12;
        #ifdef USE_COLOR
          float luminous = smoothstep(.16,.62,diffuseColor.g+.13*diffuseColor.r);
          outgoingLight += diffuseColor.rgb * luminous * vColor.g * 2.7;
        #endif
        float edge = 1.0 - clamp(dot(normal,normalize(vViewPosition)),0.0,1.0);
        float sky = smoothstep(-0.55,0.65,normal.y);
        outgoingLight += edge*edge*edge * mix(vec3(.045,.054,.086),vec3(.39,.255,.14),sky)
                         * (.135 + diffuseColor.rgb*.64);
        #include <opaque_fragment>
      `);
    };
    mat.needsUpdate = true;
  });
  for(const skin of skins){
    if(character!=="pumpkin")fittings(root,skin,character);
    costume(skin,character,close);
    articulate(root,skin,character,clips);
    if(close)skin.geometry=refine(skin.geometry);
  }
  tailor(root,character,clips);
  scarf(root,character);
}
