import { P, projectLayer, projectionSize, graticulePaths } from "../vendor/world-orogen/full/v2/js/view/projections.js";

const VALID_PROJECTIONS = new Set(Object.keys(P));

export class CartographicRenderer {
 constructor(canvas) {
  if(!(canvas instanceof HTMLCanvasElement))throw new TypeError("A cartographic canvas is required.");
  this.canvas=canvas;
  this.context=canvas.getContext("2d",{alpha:false});
  if(!this.context)throw new Error("The 2D cartographic canvas is unavailable.");
  this.projection="equirect";
  this.surface=null;
  this.projectedCanvas=null;
  this.visible=false;
  this.resizeObserver=typeof ResizeObserver!=="undefined"?new ResizeObserver(()=>this.resize()):null;
  this.resizeObserver?.observe(canvas.parentElement||canvas);
  this.resize();
 }
 setVisible(visible) {
  this.visible=Boolean(visible);
  if(this.visible)this.resize();
 }
 setProjection(projection) {
  if(!VALID_PROJECTIONS.has(projection))throw new Error("Unknown map projection: "+projection);
  if(this.projection===projection)return;
  this.projection=projection;
  this.projectSurface();
  this.draw();
 }
 setSurface(width,height,pixels,time=0,layer="Plates") {
  if(!Number.isInteger(width)||!Number.isInteger(height)||width<2||height<2||!pixels||pixels.length!==width*height*4)
   throw new Error("The geological map raster is invalid.");
  this.surface={width,height,pixels,time,layer};
  this.projectSurface();
  this.draw();
 }
 clear() {
  this.surface=null;this.projectedCanvas=null;this.draw();
 }
 resize() {
  const rect=this.canvas.getBoundingClientRect(),ratio=Math.min(2,window.devicePixelRatio||1);
  const width=Math.max(1,Math.round(rect.width*ratio)),height=Math.max(1,Math.round(rect.height*ratio));
  if(this.canvas.width!==width||this.canvas.height!==height){this.canvas.width=width;this.canvas.height=height;}
  this.draw();
 }
 projectSurface() {
  if(!this.surface){this.projectedCanvas=null;return;}
  const {width,height,pixels}=this.surface;
  const source={kind:"rgba",W:width,H:height,data:pixels};
  const projected=this.projection==="equirect"?source:projectLayer(source,this.projection,{});
  const output=document.createElement("canvas");
  output.width=projected.W;output.height=projected.H;
  const context=output.getContext("2d");
  const image=context.createImageData(projected.W,projected.H);
  image.data.set(projected.data);
  context.putImageData(image,0,0);
  this.projectedCanvas=output;
 }
 draw() {
  const ctx=this.context,width=this.canvas.width,height=this.canvas.height;
  if(!ctx||!width||!height)return;
  ctx.fillStyle="#081116";ctx.fillRect(0,0,width,height);
  if(!this.projectedCanvas){
   ctx.fillStyle="#91a3aa";ctx.font="12px system-ui";ctx.textAlign="center";ctx.textBaseline="middle";
   ctx.fillText("Build geological history to populate the map",width/2,height/2);
   return;
  }
  const ratio=Math.min(width*.94/this.projectedCanvas.width,height*.78/this.projectedCanvas.height);
  const drawWidth=this.projectedCanvas.width*ratio,drawHeight=this.projectedCanvas.height*ratio;
  const x=(width-drawWidth)/2,y=(height-drawHeight)*.44;
  ctx.imageSmoothingEnabled=true;
  ctx.drawImage(this.projectedCanvas,x,y,drawWidth,drawHeight);
  this.drawGraticule(ctx,x,y,drawWidth,drawHeight);
 }
 drawGraticule(ctx,x,y,width,height) {
  const [x0,x1,y0,y1]=P[this.projection].bounds({});
  const paths=graticulePaths(this.projection,{},30);
  ctx.save();ctx.strokeStyle="rgba(196,218,225,.22)";ctx.lineWidth=Math.max(1,this.canvas.width/1800);
  for(const path of paths){
   ctx.beginPath();
   path.forEach(([lon,lat],index)=>{
    const px=x+(lon-x0)/(x1-x0)*width,py=y+(y1-lat)/(y1-y0)*height;
    if(index===0)ctx.moveTo(px,py);else ctx.lineTo(px,py);
   });
   ctx.stroke();
  }
  ctx.restore();
 }
 exportCanvas() {
  return this.projectedCanvas;
 }
 destroy() {
  this.resizeObserver?.disconnect();
  this.surface=null;this.projectedCanvas=null;
 }
}

export function createCartographicRenderer(canvas) {
 return new CartographicRenderer(canvas);
}
