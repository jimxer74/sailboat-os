const host = document.querySelector("#map");
const mode = location.hash.slice(1);
const series = (length,fn) => Array.from({length},(_,i) => fn(i));
const coast = [[0,0],...series(801,x => [x,120+30*Math.sin(x/65)+5*Math.cos(x/3)]),[800,0],[0,0]];
const track = series(401,x => [x,290+40*Math.sin(x/70)]);
const route = [[400,track.at(-1)[1]],[510,340],[720,300]];
const ais = series(30,i => [70+23*i,220+100*Math.sin(i*3)**2]);
const frame = () => new Promise(resolve => requestAnimationFrame(resolve));
const heap = () => Math.round(performance.memory.usedJSHeapSize/1048576*10)/10;
const debug = {};
function svg() {
  const shape = (points,color) => '<polyline points="'+points.join(" ")+'" fill="none" stroke="'+color+'" stroke-width="2"/>';
  host.innerHTML = '<svg width="800" height="480" style="background:#baddeb"><g><polygon fill="#ded9c8" points="'+coast.join(" ")+'"/>'+
    shape(track,"#174050")+shape(route,"#c66333")+ais.map(([x,y]) => '<circle cx="'+x+'" cy="'+y+'" r="4"/>').join("")+'</g></svg>';
  const g = host.querySelector("g");
  return { move: (x,k) => g.setAttribute("transform","translate("+(400-x*k)+" "+(240-240*k)+") scale("+k+")"),
    remove: () => host.replaceChildren() };
}
async function gl() {
  const css = document.createElement("link");
  css.rel = "stylesheet";
  css.href = "/maplibre-gl.css";
  document.head.append(css);
  const lib = await import("/maplibre-gl.mjs");
  lib.setWorkerUrl("/maplibre-gl-worker.mjs");
  const point = ([x,y]) => [20+(x-400)*360/524288,38-(y-240)*360/524288*Math.cos(38*Math.PI/180)];
  const feature = (type,coordinates,id) => ({type:"Feature",properties:{id},geometry:{type,coordinates}});
  const features = [feature("Polygon",[coast.map(point)],"land"),feature("LineString",track.map(point),"track"),
    feature("LineString",route.map(point),"route"),...ais.map(p => feature("Point",point(p),"ais"))];
  const layers = [["land","fill","#ded9c8"],["track","line","#174050"],["route","line","#c66333"],["ais","circle","#000000"]]
    .map(([id,type,color]) => ({id,type,source:"scene",filter:["==","id",id],
      paint:{[type+"-color"]:color,...(type==="line"?{"line-width":2}:type==="circle"?{"circle-radius":4}:{})}}));
  const map = new lib.Map({container:host,center:[20,38],zoom:10,fadeDuration:0,attributionControl:false,
    style:{version:8,sources:{scene:{type:"geojson",data:{type:"FeatureCollection",features}}},layers:[
      {id:"water",type:"background",paint:{"background-color":"#baddeb"}},...layers]}});
  await new Promise((ok,fail) => {map.once("idle",ok);map.once("error",e=>fail(e.error));});
  const ctx = map.getCanvas().getContext("webgl2");
  const ext = ctx.getExtension("WEBGL_debug_renderer_info");
  debug.renderer = ext && ctx.getParameter(ext.UNMASKED_RENDERER_WEBGL);
  debug.features = map.queryRenderedFeatures().length;
  return {move: (x,k) => new Promise(resolve => {
    map.once("render",resolve);
    map.jumpTo({center:point([x,240]),zoom:10+Math.log2(k)});
  }), remove: () => map.remove()};
}
async function run() {
  const runs = [];
  for (let pass=0;pass<3;pass++) {
    const start = performance.now();
    let scene;
    if (mode === "svg") scene = svg();
    else {
      try { scene = await gl(); }
      catch (err) {
        debug.failure = String(err).slice(0,200);
        if (mode !== "fallback") throw err;
        scene = svg();
      }
    }
    await frame();
    await frame();
    const startup = performance.now()-start;
    const intervals = [];
    let last = performance.now();
    for(let i=1;i<=60;i++) {
      const t = i*Math.PI/30;
      const render = scene.move(400+60*Math.sin(t),1+0.35*(1-Math.cos(t)));
      if (render) await render;
      else await frame();
      const at = performance.now();
      intervals.push(at-last);
      last = at;
    }
    intervals.sort((a,b)=>a-b);
    const heapMiB = heap();
    scene.remove();
    runs.push({startup:Math.round(startup),median:Math.round(intervals[29]),p95:Math.round(intervals[56]),heapMiB,children:host.childElementCount});
  }
  return {browser:navigator.userAgent, ...debug,runs};
}
run().catch(e=>({error:String(e),...debug})).then(data=>fetch("/result",{method:"POST",body:JSON.stringify(data)}));
