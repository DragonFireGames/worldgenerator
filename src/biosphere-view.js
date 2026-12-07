import { loadBiosphere,saveBiosphere } from "./biosphere-data.js";
function createElement(tag,className,text){
 const element=document.createElement(tag);
 if(className)element.className=className;
 if(text!==undefined)element.textContent=text;
 return element;
}
function createPanel(title,description,status){
 const panel=createElement("section","biosphere-panel");
 panel.append(createElement("p","biosphere-eyebrow",status),createElement("h2","",title),createElement("p","biosphere-description",description));
 return panel;
}
export async function mountBiosphereView({world,planet,parent,onReturn}){
 if(!world?.id||!planet?.id)throw new Error("A saved world and selected planet are required.");
 const root=document.getElementById("biosphere-view");
 if(!root)throw new Error("The biosphere view container is missing.");
 const biosphere=await loadBiosphere(world.id,planet.id);
 const stageStates=Object.assign({},world.stageStates||{},{biosphere:"in-progress"});
 await WorldStorage.updateWorld(world.id,{currentStage:"biosphere",stageStates});
 root.replaceChildren();
 const header=createElement("header","biosphere-header");
 const back=createElement("button","button quiet","← Return to planet development");
 back.type="button";
 back.addEventListener("click",()=>Promise.resolve(onReturn?.()).catch(error=>{console.error(error);}));
 const identity=createElement("div","biosphere-identity");
 identity.append(createElement("p","biosphere-eyebrow","WORLD GENERATOR · STAGE 03"),createElement("h1","",planet.name||"Unnamed world"));
 const subtitle=parent?planet.classification+" · moon of "+parent.name:((planet.habitabilityClass||planet.classification||"Planet")+" · "+Number(planet.semiMajorAxisAU||0).toFixed(3)+" AU");
 identity.append(createElement("p","biosphere-subtitle",subtitle));
 header.append(back,identity,createElement("span","biosphere-stage-label","BIOSPHERE"));
 const intro=createElement("section","biosphere-intro");
 intro.append(createElement("p","biosphere-eyebrow","PLANETARY LIFE SYSTEM"),createElement("h2","","From planetary conditions to living worlds"),createElement("p","","This workspace is separate from the solar-system and planet-development interfaces. Its ecological history and generated life will be stored independently for this planet."));
 const grid=createElement("div","biosphere-grid");
 grid.append(
  createPanel("Living lineages","Organisms, clades, evolutionary relationships, and the traits that distinguish them.","01 · LIFE"),
  createPanel("Evolutionary history","Speciation, adaptation, extinction, and the changing composition of ecosystems through time.","02 · EVOLUTION"),
  createPanel("Fossil record","Preserved organisms and evidence connecting present ecosystems to earlier biospheres.","03 · DEEP TIME")
 );
 const footer=createElement("footer","biosphere-footer","BIOSPHERE DATA · "+biosphere.lineages.length+" LINEAGES · "+biosphere.fossilRecord.length+" FOSSIL RECORDS");
 root.append(header,intro,grid,footer);
 root.hidden=false;
 document.body.classList.add("biosphere-active");
}
