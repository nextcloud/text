import{z as n,A as o}from"./index-DeC-jHBz.chunk.mjs";function a(t,i){if(!t.startsWith("@{")||!t.endsWith("}"))return;const{value:s,diagnostics:r}=n(t.slice(1));if(!(r.some(e=>e.severity==="error")||!o(s)||Object.keys(s).length!==1))return i.find(e=>e===s.view)}function f(t){return a(t,["collapsed"])!==void 0}export{a as f,f as i};
//# sourceMappingURL=fold-SXm6oRHV.chunk.mjs.map
