import test from 'node:test';import assert from 'node:assert/strict';import {standings,winner,qualificationTied} from './league.js';
const teams=[{id:'A',name:'Alpha'},{id:'B',name:'Beta'}],m={home:'A',away:'B',stage:'group',status:'completed',hs:3,as:1};
test('win and goal difference',()=>{const [a,b]=standings(teams,[m]);assert.equal(a.pts,3);assert.equal(a.gd,2);assert.equal(b.l,1)});
test('draw or corrected result replaces the original, without double counting',()=>{const [a,b]=standings(teams,[{...m,hs:1}]);assert.equal(a.pts,1);assert.equal(b.pts,1);assert.equal(a.p,1)});
test('ignore unfinished and knockout matches',()=>assert.equal(standings(teams,[{...m,status:'scheduled'},{...m,stage:'semi'}])[0].p,0));
test('penalty winner',()=>assert.equal(winner({...m,hs:1,penaltyWinner:'B'}),'B'));
test('custom points settings',()=>assert.equal(standings(teams,[m],{points_win:2})[0].pts,2));
test('tied qualifying positions',()=>assert.equal(qualificationTied([{pts:5,gd:1,gf:3},{pts:5,gd:1,gf:3},{pts:2,gd:0,gf:1}]),true));
