import test from "node:test";
import assert from "node:assert/strict";
import { parts, rect, sanitize, render, buildImagePrompt, buildPrompt } from "../shared/param-skin/index.ts";
import { FACES, type PartKey } from "../shared/param-skin/uv.ts";
import { generateParamSkin, parseParamRaw, encodeParamRaw } from "../worker/generate-params.ts";
import { decodePng, encodePng } from "../worker/image-codec.ts";
import type { Env } from "../worker/types.ts";

const base = { top: {style:"tshirt", color:"#174066"}, bottom:{style:"jeans",color:"#224455"}, shade:"none", texture:"none" };
const palette = { A:"#ff00aa", B:"#04aabb" };
const make = (patches: unknown[], slim=false) => sanitize({...base,slim,design:{palette,patches}});
const ink = [255,0,170,255];
const at = (pixels: Uint8Array | Uint8ClampedArray,x:number,y:number) => Array.from(pixels.slice((y*64+x)*4,(y*64+x)*4+4));

test("V2 all 72 faces with classic and slim UV, no spill or holes",()=>{
  for(const slim of [false,true]){
    const P=parts(slim);
    const before=render(sanitize({...base,slim})).pixels;
    for(const part of Object.keys(P) as PartKey[]) for(const face of FACES){
      const [x,y,w,h]=rect(P[part],face);
      const {pixels,rep}=render(make([{part,face,rows:["A"]}],slim));
      assert.deepEqual(at(pixels,x,y),ink,part+face);
      assert.equal(rep.baseHole+rep.stray+rep.partial,0);
      const expected=before.slice();
      expected.set(ink,(y*64+x)*4);
      assert.deepEqual(pixels,expected,part+face+w+h);
    }
  }
});
test("V2 mirror, clip, protect eyes and preserve raw design",()=>{
  for(const slim of [false,true]){
    const spec=make([{part:"rArmO",x:3,y:6,rows:"AAAA/A",mirror:true},{part:"headO",x:1,y:4,rows:["AA"]}],slim);
    const restored=parseParamRaw(encodeParamRaw(spec))!;
    const pixels=render(restored).pixels;
    assert.deepEqual(pixels,render(spec).pixels);
    assert.deepEqual(at(pixels,slim?46:47,42),ink);
    assert.deepEqual(at(pixels,52,58),ink);
    assert.notDeepEqual(at(pixels,41,12),ink);
  }
});
test("V2 rejects malformed patches, ignores unknown ink, clears only outer pixels",()=>{
  const bad=[null,{part:"__proto__",rows:["A"]},{part:"body",rows:["--Z"]},{part:"bodyO",face:"any",rows:"A"},{part:"head",x:-1,rows:"A"}];
  assert.deepEqual(render(make(bad)).pixels,render(sanitize(base)).pixels);
  const pixels=render(make([...bad,{part:"bodyO",rows:"AA"},{part:"bodyO",rows:".-"}])).pixels;
  assert.deepEqual(at(pixels,20,36),ink);
  assert.equal(at(pixels,21,36)[3],0);
});
test("V2 single model call per image or text, including truncated detail recovery",async()=>{
  for(const prompt of [buildImagePrompt(""),buildPrompt("test")])assert.match(prompt,/V2 pixel design/);
  const original=globalThis.fetch;
  const env={DEEPSEEK_API_KEY:"test"} as Env;
  const upload=encodePng({width:64,height:64,data:new Uint8Array(render(sanitize(base)).pixels)});
  let calls=0;
  try{
    for(const source of ["image","text"] as const)for(const truncated of [false,true]){
      const text=JSON.stringify(make([{part:"bodyO",x:3,y:4,rows:["AA"]}]));
      globalThis.fetch=async()=>{calls++;return Response.json({choices:[{message:{content:truncated?text.slice(0,-7):text}}]})};
      const prev=calls;
      const result=await generateParamSkin(env,{source,upload,model:"classic",prompt:"jacket"});
      assert.equal(calls,prev+1);
      assert.equal(result.uv_score,1);
      assert.deepEqual(at(decodePng(result.png).data,23,40),truncated?[0,0,0,0]:ink);
    }
  }finally{globalThis.fetch=original}
});
