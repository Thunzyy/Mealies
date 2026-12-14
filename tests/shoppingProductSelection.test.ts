import assert from 'node:assert/strict';
import test from 'node:test';
import { changeProductQuantity, setProductQuantity, submitProductSelection, toggleProductSelection } from '../src/lib/shoppingProductSelection';
const carrot = { id: 'carrot', name: 'Carotte' };
const potato = { id: 'potato', name: 'Pomme de terre' };
test('quantities select, increment, remove at zero and cap at 999', () => {
 let selection=changeProductQuantity([],carrot,1);
 selection=changeProductQuantity(selection,carrot,1);
 assert.equal(selection[0].quantity,2);
 assert.equal(changeProductQuantity(selection,carrot,-2).length,0);
 assert.equal(changeProductQuantity(selection,carrot,1000)[0].quantity,999);
});
test('batch writes each selected quantity sequentially', async () => {
 const selection=[{...carrot,quantity:2},{...potato,quantity:3}];
 const writes: string[]=[];
 const result=await submitProductSelection(selection,async(name,qty)=>{writes.push(`${name}:${qty}`);},()=>true);
 assert.deepEqual(writes,['Carotte:2','Pomme de terre:3']);
 assert.deepEqual(result.completed,['carrot','potato']); assert.equal(result.stopped,false);
});
test('uncertain request stops batch and is not retried', async () => {
 let calls=0;
 const result=await submitProductSelection([{...carrot,quantity:1},{...potato,quantity:1},{id:'other',name:'Autre',quantity:1}],async()=>{calls++;if(calls===2)throw Error('network after POST');},()=>true);
 assert.equal(calls,2);assert.deepEqual(result.completed,['carrot']);assert.equal(result.uncertain?.id,'potato');
});
test('unmount or account change prevents subsequent writes', async()=>{
 let current=true,calls=0;
 const result=await submitProductSelection([{...carrot,quantity:1},{...potato,quantity:1}],async()=>{calls++;current=false;},()=>current);
 assert.equal(calls,1);assert.equal(result.stopped,true);
});

test('selecting an inventory product leaves its quantity unspecified until explicitly entered', () => {
 const selection=toggleProductSelection([],carrot);
 assert.equal(selection.length,1);
 assert.equal(selection[0].id,carrot.id);
 assert.equal(selection[0].quantity,undefined);
 assert.deepEqual(toggleProductSelection(selection,carrot),[]);
});

test('clearing a selected product quantity keeps the product selected and preserves other amounts', () => {
 let selection=toggleProductSelection([],carrot);
 selection=toggleProductSelection(selection,potato);
 selection=setProductQuantity(selection,carrot.id,1.5);
 selection=setProductQuantity(selection,potato.id,3);
 assert.equal(selection[0].quantity,1.5);
 selection=setProductQuantity(selection,carrot.id,undefined);
 assert.deepEqual(selection.map(item=>item.id),['carrot','potato']);
 assert.equal(selection[0].quantity,undefined);
 assert.equal(selection[1].quantity,3);
});

test('a late quantity edit cannot reselect an inventory product that was removed', () => {
 let selection=toggleProductSelection([],carrot);
 selection=toggleProductSelection(selection,carrot);
 assert.deepEqual(setProductQuantity(selection,carrot.id,4),[]);
});

test('batch additions preserve unspecified quantities without forcing one or dropping selected products', async () => {
 let selection=toggleProductSelection([],carrot);
 selection=toggleProductSelection(selection,potato);
 selection=setProductQuantity(selection,potato.id,1.5);
 const writes: Array<{name:string;quantity:number|undefined}>=[];
 const result=await submitProductSelection(selection,async(name,quantity)=>{writes.push({name,quantity});},()=>true);
 assert.deepEqual(writes,[{name:'Carotte',quantity:undefined},{name:'Pomme de terre',quantity:1.5}]);
 assert.deepEqual(result.completed,['carrot','potato']);
 assert.equal(result.stopped,false);
});
