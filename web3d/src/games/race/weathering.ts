import * as T from 'three';

// A seamless moisture field shared by all surfaces. No noise generation during play.
function moistureField() {
  const size=256, pixels=new Uint8Array(size*size);
  let seed=3819;
  for(let n=4;n<=128;n*=2){
    const grid=Float32Array.from({length:n*n},()=> (seed=seed*16807%2147483647)/2147483647);
    const sample=(x:number,y:number)=>grid[(y%n)*n+x%n];
    const weight=109*Math.pow(4/n,.77);
    for(let i=0;i<size*size;i++){
      const u=i%size*n/size,v=Math.floor(i/size)*n/size,x=Math.floor(u),y=Math.floor(v);
      const f=T.MathUtils.smoothstep(u-x,0,1),g=T.MathUtils.smoothstep(v-y,0,1);
      const top=T.MathUtils.lerp(sample(x,y),sample(x+1,y),f);
      const bottom=T.MathUtils.lerp(sample(x,y+1),sample(x+1,y+1),f);
      pixels[i]+=Math.round(weight*T.MathUtils.lerp(top,bottom,g));
    }
  }
  const map=new T.DataTexture(pixels,size,size,T.RedFormat);
  map.generateMipmaps=true;
  map.minFilter=T.LinearMipmapLinearFilter;map.magFilter=T.LinearFilter;
  map.wrapS=map.wrapT=T.RepeatWrapping;
  map.needsUpdate=true;
  return map;
}

export function weatherSurfaces(scene:T.Scene){
  const field=moistureField();
  const seen=new Set<T.Material>();
  scene.traverse(node=>{
    const mesh=node as T.Mesh;
    if(!mesh.isMesh) return;
    for(const material of Array.isArray(mesh.material)?mesh.material:[mesh.material]){
      if(!(material instanceof T.MeshStandardMaterial) || seen.has(material)) continue;
      seen.add(material);
      const kind=material.map?.name;
      if(!kind?.startsWith('surface/')) continue;
      const metal=/metal/.test(kind), wood=/bark|wood|plank/.test(kind);
      const valley=!!material.userData.valley;
      const absorb=kind.includes("leafy_grass") ? .14 : metal ? .24 : wood ? .48 : .63;
      material.onBeforeCompile=shader=>{
        if(valley){
          shader.vertexShader='varying float vHeight;\n'+shader.vertexShader.replace('#include <begin_vertex>', `#include <begin_vertex>
            vHeight=position.y;`);
          shader.fragmentShader='varying float vHeight;\n'+shader.fragmentShader.replace('#include <fog_fragment>', `#include <fog_fragment>
            #ifdef USE_FOG
              gl_FragColor.rgb=mix(gl_FragColor.rgb,fogColor,.84*(1.-smoothstep(-32.,-2.,vHeight)));
            #endif
          `);
        }
        shader.uniforms.uDamp={value:field};
        shader.uniforms.uAbsorb={value:absorb};
        shader.fragmentShader='uniform sampler2D uDamp;\nuniform float uAbsorb;\n'+shader.fragmentShader
          .replace('#include <map_fragment>',`
            #include <map_fragment>
            vec2 patchUV=vec2(.217*vMapUv.x+.054*vMapUv.y,.183*vMapUv.y-.075*vMapUv.x);
            float wet=smoothstep(.35,.68,texture2D(uDamp,patchUV).r);
            float grit=dot(diffuseColor.rgb,vec3(.2126,.7152,.0722));
            diffuseColor.rgb=mix(diffuseColor.rgb,vec3(grit),.22);
            diffuseColor.rgb*=mix(vec3(.96,.96,.93),vec3(.39,.46,.49),wet*uAbsorb);
          `).replace('#include <roughnessmap_fragment>',`
            #include <roughnessmap_fragment>
            roughnessFactor=mix(roughnessFactor,max(.28,roughnessFactor*.44),wet*uAbsorb);
          `);
      };
      material.customProgramCacheKey=()=> 'race-damp-'+absorb+'-'+valley;
    }
  });
}
