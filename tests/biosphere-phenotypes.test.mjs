import test from "node:test";
import assert from "node:assert/strict";
import {
  getBodyPlans,
  getBodyPlan,
  getBodyPlanDescription,
  inferBodyPlanId
} from "../src/biosphere-phenotypes.js";

test("the hardcoded phenotype catalogue contains complete architecture definitions", () => {
  const plans = getBodyPlans();
  assert.ok(plans.length >= 12);
  for (const plan of plans) {
    assert.ok(plan.id);
    assert.ok(plan.name);
    assert.ok(plan.architecture);
    assert.ok(plan.fixedFeatures);
    assert.ok(plan.variableFeatures);
    assert.ok(Array.isArray(plan.groups));
  }
});

test("body-plan catalogue filters by organism group", () => {
  assert.ok(getBodyPlans("plant").length > 0);
  assert.ok(getBodyPlans("fungus").some(plan => plan.id === "fungal-mycelial"));
  assert.ok(getBodyPlans("microbe").some(plan => plan.id === "unicellular"));
  assert.ok(getBodyPlans("animal").every(plan => plan.groups.includes("animal")));
});

test("known starting templates resolve to their intended body architectures", () => {
  assert.equal(inferBodyPlanId({ id: "earth-human" }), "vertebrate-biped");
  assert.equal(inferBodyPlanId({ id: "earth-gray-wolf" }), "vertebrate-quadruped");
  assert.equal(inferBodyPlanId({ id: "fantasy-griffin" }), "vertebrate-six-limbed");
  assert.equal(inferBodyPlanId({ id: "earth-junglefowl" }), "vertebrate-winged-biped");
});

test("legacy body-plan descriptions are mapped to a compatible hardcoded architecture", () => {
  assert.equal(inferBodyPlanId({
    taxonomicGroup: "animal",
    bodyPlan: "Bipedal primate with dexterous hands"
  }), "vertebrate-biped");
  assert.equal(inferBodyPlanId({
    taxonomicGroup: "animal",
    bodyPlan: "Cephalopod with a mantle and eight arms"
  }), "mollusc-cephalopod");
  assert.equal(inferBodyPlanId({
    taxonomicGroup: "plant",
    bodyPlan: "Rooted vascular plant with stems and leaves"
  }), "vascular-plant");
});

test("body-plan descriptions are sourced from the hardcoded architecture", () => {
  const plan = getBodyPlan("vertebrate-quadruped");
  assert.ok(plan);
  assert.match(getBodyPlanDescription(plan.id), /four primary limbs/i);
  assert.equal(getBodyPlan("missing-plan"), null);
});

test("biological phenotype fields are restricted by organism group", async()=>{const {getBiologicalTraitSchema,normalizeBiologicalTraits}=await import("../src/biosphere-phenotypes.js");assert.deepEqual(normalizeBiologicalTraits("animal",{thermoregulation:"endothermic",reproductionMode:"live-bearing"}),{thermoregulation:"endothermic",reproductionMode:"live-bearing"});assert.deepEqual(normalizeBiologicalTraits("plant",{thermoregulation:"endothermic",reproductionMode:"clonal"}),{reproductionMode:"clonal"});assert.ok(getBiologicalTraitSchema("plant").every(field=>field.id!=="thermoregulation"));assert.equal(normalizeBiologicalTraits("fungus",{}).reproductionMode,"spores");});
