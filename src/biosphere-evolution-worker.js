import { runEvolutionSimulation } from "./biosphere-constraint-solver.js";

self.addEventListener("message",event=>{
 try{
  const result=runEvolutionSimulation(event.data||{});
  self.postMessage({ok:true,result});
 }catch(error){
  self.postMessage({ok:false,error:error?.message||String(error),stack:error?.stack||""});
 }
});
