const test=require("node:test");
const assert=require("node:assert/strict");
const {productMatchesFilters}=require("../config.js");

test("category, size, availability and fabric filters combine",()=>{
  const product={category:"Sewn African Fabrics",cat:"Dresses",size:"Medium",fabricType:"Ankara",quantity:2,fulfillment:["Ready-to-Ship","Custom-Made"]};
  const filters={category:"Dresses",size:"medium",availability:"ready",fabricType:"ankara"};
  assert.equal(productMatchesFilters(product,filters),true);
  assert.equal(productMatchesFilters(product,{...filters,size:"Small"}),false);
  assert.equal(productMatchesFilters(product,{...filters,fabricType:"Kente"}),false);
  assert.equal(productMatchesFilters(product,{...filters,category:"Handmade Crochet"}),false);
  assert.equal(productMatchesFilters({...product,quantity:0},filters),false);
  assert.equal(productMatchesFilters({...product,quantity:0},{...filters,availability:"custom"}),true);
});

test("legacy listings remain visible and missing fabric types are not guessed",()=>{
  const product={category:"Handmade Crochet",cat:"Bags",size:"One size",quantity:1};
  const filters={category:"All",size:"",availability:"ready",fabricType:""};
  assert.equal(productMatchesFilters(product,filters),true);
  assert.equal(productMatchesFilters(product,{...filters,availability:"custom"}),false);
  assert.equal(productMatchesFilters(product,{...filters,fabricType:"Ankara"}),false);
});
