// Only for isolated food-quality unit tests. The real provenance implementation,
// service query, CAS writes and negative authorization cases are exercised with
// disposable PostgreSQL in recipe-provenance.test.mjs.
export const verifiedRecipeFixture={
 async resolveRecipeProvenance(userId,request){
  if(!userId)throw Error('Unit fixture requires authenticated membership');
  return {owner:userId,planId:'11111111-1111-4111-8111-111111111111',binding:'a'.repeat(64),
   mealTitle:request.mealTitle,ingredients:request.ingredients??[{name:'Bananas',amount:'2'}],servings:request.servings??2,
   pantryOnly:request.pantryOnly===true,diet:request.diet??'',avoidIngredients:request.avoidIngredients??'',availableEquipment:request.availableEquipment??['Stovetop'],maximumMinutes:request.maximumMinutes??240,
   source:{result:{}}};
 },
 async persistOrdinaryReplacement(){},
 RecipeProvenanceError:class extends Error{},
};
