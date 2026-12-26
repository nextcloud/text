function h(t){return t.titlePosition?.startsWith("bottom")===!0}function a(t){return t.titlePosition?.endsWith("left")?-1:t.titlePosition?.endsWith("right")?1:0}function d(t,[i,s,n,e],o,r){const u=a(t),c=(n-i)/2-r-(t.title?.width??0)/2;return{x:(i+n)/2+u*c,y:h(t)?e-o:s+o}}export{a,h as b,d as t};
//# sourceMappingURL=title-DJOEI8S4.chunk.mjs.map
