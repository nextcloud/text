import{p as at}from"./chunk-JWPE2WC7-Um0N1nqt.chunk.mjs";import{Y as T,a0 as V,bi as rt,g as nt,s as it,a as lt,b as st,x as ot,v as ct,_ as g,l as _,c as pt,Q as ut,T as dt,ab as gt,d as ht,B as ft,R as mt}from"./mermaid.core-DTvhvuQx.chunk.mjs";import{p as xt}from"./cynefin-EF2NZ3EQ-DUYRyZiT.chunk.mjs";import{d as J}from"./arc-B8nnJ8Wn.chunk.mjs";import{o as yt}from"./ordinal-JciKjLuy.chunk.mjs";import"./modulepreload-polyfill-CBWYtosv.chunk.mjs";import"./index-BJJomqv5.chunk.mjs";import"./translation-DoG5ZELJ-Bw-74YnY.chunk.mjs";import"./runtime-core.esm-bundler-ThmcFW8n.chunk.mjs";import"./init-CbUY40dC.chunk.mjs";function vt(t,n){return n<t?-1:n>t?1:n>=t?0:NaN}function wt(t){return t}function St(){var t=wt,n=vt,w=null,c=T(0),p=T(V),k=T(0);function i(e){var r,s=(e=rt(e)).length,h,S,A=0,f=new Array(s),l=new Array(s),C=+c.apply(this,arguments),O=Math.min(V,Math.max(-V,p.apply(this,arguments)-C)),D,F=Math.min(Math.abs(O)/s,k.apply(this,arguments)),u=F*(O<0?-1:1),$;for(r=0;r<s;++r)($=l[f[r]=r]=+t(e[r],r,e))>0&&(A+=$);for(n!=null?f.sort(function(R,m){return n(l[R],l[m])}):w!=null&&f.sort(function(R,m){return w(e[R],e[m])}),r=0,S=A?(O-s*u)/A:0;r<s;++r,C=D)h=f[r],$=l[h],D=C+($>0?$*S:0)+u,l[h]={data:e[h],index:r,value:$,startAngle:C,endAngle:D,padAngle:F};return l}return i.value=function(e){return arguments.length?(t=typeof e=="function"?e:T(+e),i):t},i.sortValues=function(e){return arguments.length?(n=e,w=null,i):n},i.sort=function(e){return arguments.length?(w=e,n=null,i):w},i.startAngle=function(e){return arguments.length?(c=typeof e=="function"?e:T(+e),i):c},i.endAngle=function(e){return arguments.length?(p=typeof e=="function"?e:T(+e),i):p},i.padAngle=function(e){return arguments.length?(k=typeof e=="function"?e:T(+e),i):k},i}var $t=mt.pie,Q={sections:new Map,showData:!1},B=Q.sections,Y=Q.showData,bt=structuredClone($t),At=g(()=>structuredClone(bt),"getConfig"),Ct=g(()=>{B=new Map,Y=Q.showData,ft()},"clear"),Tt=g(({label:t,value:n})=>{if(n<0)throw new Error(`"${t}" has invalid value: ${n}. Negative values are not allowed in pie charts. All slice values must be >= 0.`);B.has(t)||(B.set(t,n),_.debug(`added new section: ${t}, with value: ${n}`))},"addSection"),kt=g(()=>B,"getSections"),Dt=g(t=>{Y=t},"setShowData"),Mt=g(()=>Y,"getShowData"),K={getConfig:At,clear:Ct,setDiagramTitle:ct,getDiagramTitle:ot,setAccTitle:st,getAccTitle:lt,setAccDescription:it,getAccDescription:nt,addSection:Tt,getSections:kt,setShowData:Dt,getShowData:Mt},Ot=g((t,n)=>{at(t,n),n.setShowData(t.showData),t.sections.map(n.addSection)},"populateDb"),Rt={parse:g(async t=>{const n=await xt("pie",t);_.debug(n),Ot(n,K)},"parse")},zt=g(t=>`
  .pieCircle{
    stroke: ${t.pieStrokeColor};
    stroke-width : ${t.pieStrokeWidth};
    opacity : ${t.pieOpacity};
  }
  .pieCircle.highlighted{
    scale: 1.05;
    opacity: 1;
  }
  .pieCircle.highlightedOnHover:hover{
    transition-duration: 250ms;
    scale: 1.05;
    opacity: 1;
  }
  .pieOuterCircle{
    stroke: ${t.pieOuterStrokeColor};
    stroke-width: ${t.pieOuterStrokeWidth};
    fill: none;
  }
  .pieTitleText {
    text-anchor: middle;
    font-size: ${t.pieTitleTextSize};
    fill: ${t.pieTitleTextColor};
    font-family: ${t.fontFamily};
  }
  .slice {
    font-family: ${t.fontFamily};
    fill: ${t.pieSectionTextColor};
    font-size:${t.pieSectionTextSize};
    // fill: white;
  }
  .legend text {
    fill: ${t.pieLegendTextColor};
    font-family: ${t.fontFamily};
    font-size: ${t.pieLegendTextSize};
  }
`,"getStyles"),Ft=zt,Ht=g(t=>{const n=[...t.values()].reduce((c,p)=>c+p,0),w=[...t.entries()].map(([c,p])=>({label:c,value:p})).filter(c=>c.value/n*100>=1);return St().value(c=>c.value).sort(null)(w)},"createPieArcs"),Wt=g((t,n,w,c)=>{_.debug(`rendering pie chart
`+t);const p=c.db,k=pt(),i=ut(p.getConfig(),k.pie),e=40,r=18,s=4,h=450,S=h,A=dt(n),f=A.append("g");f.attr("transform","translate("+S/2+","+h/2+")");const{themeVariables:l}=k;let[C]=gt(l.pieOuterStrokeWidth);C??=2;const O=i.legendPosition,D=i.textPosition,F=i.donutHole>0&&i.donutHole<=.9?i.donutHole:0,u=Math.min(S,h)/2-e,$=J().innerRadius(F*u).outerRadius(u),R=J().innerRadius(u*D).outerRadius(u*D),m=f.append("g");m.append("circle").attr("cx",0).attr("cy",0).attr("r",u+C/2).attr("class","pieOuterCircle");const H=p.getSections(),U=Ht(H),X=[l.pie1,l.pie2,l.pie3,l.pie4,l.pie5,l.pie6,l.pie7,l.pie8,l.pie9,l.pie10,l.pie11,l.pie12];let E=0;H.forEach(a=>{E+=a});const j=U.filter(a=>(a.data.value/E*100).toFixed(0)!=="0"),L=yt(X).domain([...H.keys()]);m.selectAll("mySlices").data(j).enter().append("path").attr("d",$).attr("fill",a=>L(a.data.label)).attr("class",a=>{let o="pieCircle";return i.highlightSlice==="hover"?o+=" highlightedOnHover":i.highlightSlice===a.data.label&&(o+=" highlighted"),o}),m.selectAll("mySlices").data(j).enter().append("text").text(a=>(a.data.value/E*100).toFixed(0)+"%").attr("transform",a=>"translate("+R.centroid(a)+")").style("text-anchor","middle").attr("class","slice");const Z=f.append("text").text(p.getDiagramTitle()).attr("x",0).attr("y",-400/2).attr("class","pieTitleText"),z=[...H.entries()].map(([a,o])=>({label:a,value:o})),b=f.selectAll(".legend").data(z).enter().append("g").attr("class","legend");b.append("rect").attr("width",r).attr("height",r).style("fill",a=>L(a.label)).style("stroke",a=>L(a.label)),b.append("text").attr("x",r+s).attr("y",r-s).text(a=>p.getShowData()?`${a.label} [${a.value}]`:a.label);const M=Math.max(...b.selectAll("text").nodes().map(a=>a?.getBoundingClientRect().width??0));let W=h,N=S+e;const d=r+s,P=z.length*d;switch(O){case"center":b.attr("transform",(a,o)=>{const x=d*z.length/2,y=-M/2-(r+s),v=o*d-x;return"translate("+y+","+v+")"});break;case"top":W+=P,b.attr("transform",(a,o)=>{const x=u,y=-M/2-(r+s),v=o*d-x;return`translate(${y}, ${v})`}),m.attr("transform",()=>`translate(0, ${P+d})`);break;case"bottom":W+=P,b.attr("transform",(a,o)=>{const x=-u-d,y=-M/2-(r+s),v=o*d-x;return"translate("+y+","+v+")"});break;case"left":N+=r+s+M,b.attr("transform",(a,o)=>{const x=d*z.length/2,y=-u-(r+s),v=o*d-x;return"translate("+y+","+v+")"}),m.attr("transform",()=>`translate(${M+r+s}, 0)`);break;default:N+=r+s+M,b.attr("transform",(a,o)=>{const x=d*z.length/2,y=12*r,v=o*d-x;return"translate("+y+","+v+")"});break}const q=Z.node()?.getBoundingClientRect().width??0,tt=S/2-q/2,et=S/2+q/2,G=Math.min(0,tt),I=Math.max(N,et)-G;A.attr("viewBox",`${G} 0 ${I} ${W}`),ht(A,W,I,i.useMaxWidth)},"draw"),Bt={draw:Wt},Gt={parser:Rt,db:K,renderer:Bt,styles:Ft};export{Gt as diagram};
//# sourceMappingURL=pieDiagram-36ENHN4W-E4QFrnjL.chunk.mjs.map
