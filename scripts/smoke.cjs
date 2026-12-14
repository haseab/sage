const next = require('next');
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const assert = require('node:assert/strict');
const temp = fs.mkdtempSync(path.join(os.tmpdir(), 'sage-test-'));
process.env.DATABASE_PATH = path.join(temp, 'test.sqlite');
const socketPath = path.join(temp, 'app.sock');
if(!process.env.SAGE_REAL_CODEX)require('./mock-codex.cjs').installMock(temp);
const app = next({ dev: false, hostname: 'localhost' });
let server;
async function request(method, body, headers = {}, route = '/api/learn') {
  return new Promise((resolve, reject) => {
    const req = http.request({ socketPath, path: route, method, headers: { ...(body ? { 'Content-Type':'application/json' } : {}), ...headers } }, res => {
      let text = ''; res.on('data', chunk => text += chunk); res.on('end', () => resolve({status:res.statusCode,body:JSON.parse(text)}));
    });
    req.on('error', reject); req.end(body ? JSON.stringify(body) : undefined);
  });
}
(async () => {
  try {
    await app.prepare();
    server = http.createServer(app.getRequestHandler());
    await new Promise(resolve => server.listen(socketPath, resolve));
    for (const route of ['/api/learn','/api/diagnostics','/api/diagnostics/example','/api/images/example']) {
      const denied = await request('GET', undefined, {'Sec-Fetch-Site':'cross-site'}, route);
      assert.equal(denied.status,403,route);
    }
    for (const route of ['/api/learn','/api/images','/api/diagnostics/benchmark']) {
      assert.equal((await request('POST', {}, {'Sec-Fetch-Site':'same-site'}, route)).status,403,route);
    }
    for (const origin of ['null', 'https://external.example', 'invalid']) {
      assert.equal((await request('POST', {}, {Origin:origin})).status,403);
    }
    assert.equal((await request('GET', undefined, {'Sec-Fetch-Site':'same-origin'})).status,200);
    console.log('Passed: API browser request isolation.');
    let state = (await request('GET')).body;
    assert.equal(state.configured, true, 'Codex must be signed in');
    let result = await request('POST', { action:'web', title:'How does a bicycle balance?' });
    assert.equal(result.status, 200); const root = result.body.id;
    result = await request('POST', { action:'answer', nodeId:root, text:'I think moving forward helps prevent a bicycle from falling over.' });
    assert.equal(result.status, 200, JSON.stringify(result.body));
    assert.ok(result.body.message || result.body.question);
    const stuck={action:'stuck',nodeId:root,question:result.body.question,obstacle:'I do not understand balance.'};
    const before=(await request('GET')).body;
    result=await request('POST',stuck);
    assert.equal(result.status,200,JSON.stringify(result.body));
    const id=result.body.id;
    assert.equal((await request('POST',stuck)).body.id,id);
    state=(await request('GET')).body;
    assert.deepEqual(state.turns,before.turns);
    assert.equal(state.nodes.length,before.nodes.length+1);
    const branch=state.nodes.find(n=>n.id===id);
    assert.equal(branch.parent_id,root);
    assert.equal(branch.blocked_question,stuck.question);
    assert.equal(branch.replies,0);
    assert.equal(state.nodes.find(n=>n.id===root).replies,1);
    assert.equal((await request('POST',{...stuck,question:'stale'})).status,409);
    assert.equal((await request('POST',{action:'remove',nodeId:root})).status,400);
    const nested=await request('POST',{action:'stuck',nodeId:id,question:branch.question});
    assert.equal(nested.status,200,JSON.stringify(nested.body));
    const child=nested.body.id;
    assert.equal((await request('POST',{action:'answer',nodeId:id,text:'I would start with a stationary bicycle.'})).status,200);
    assert.equal((await request('POST',{action:'remove',nodeId:id})).status,200);
    state=(await request('GET')).body;
    assert.equal(state.nodes.find(n=>n.id===child).parent_id,root);
    assert.equal(state.nodes.some(n=>n.id===id),false);
    assert.equal(state.turns.some(t=>t.node_id===id),false);
    assert.equal(state.removed[0].id,id);
    assert.equal((await request('POST',{action:'restore',nodeId:id})).status,200);
    state=(await request('GET')).body;
    assert.equal(state.nodes.find(n=>n.id===child).parent_id,id);
    assert.equal(state.nodes.find(n=>n.id===id).replies,1);
    assert.equal(state.removed.length,0);
    result = await request('POST', {action:'confidence',nodeId:root,confidence:100}); assert.equal(result.status,200);
    result = await request('POST', {action:'complete',nodeId:root}); assert.equal(result.status,200);
    state = (await request('GET')).body;
    assert.equal(state.nodes.find(n => n.id === root).status, 'complete');
    assert.equal(state.nodes.find(n => n.id === branch.id).parent_id,root);
    const area=(await request('POST',{action:'web',title:'How does doubling a square’s side affect its area?'})).body.id;
    const answer={action:'answer',nodeId:area,question:'If you double both sides of a square, what happens to its area and why?'};
    const good=await request('POST',{...answer,text:'The area quadruples because both length and width double.',confidence:5});
    assert.equal(good.status,200);assert.equal(good.body.prerequisiteId,undefined);
    const bad={...answer,text:'The area always doubles because it is directly proportional to the side length.',confidence:100,turnId:require('node:crypto').randomUUID()};
    const detected=await request('POST',bad);
    assert.equal(detected.status,200);
    const gap=detected.body.prerequisiteId;
    assert.ok(gap,'a specific false assumption should generate a prerequisite');
    assert.equal(detected.body.question,bad.question);
    assert.equal((await request('POST',bad)).body.prerequisiteId,gap);
    const again={...bad,turnId:undefined};
    assert.equal((await request('POST',again)).body.prerequisiteId,gap);
    state=(await request('GET')).body;
    const steps=state.nodes.filter(n=>n.parent_id===area);
    assert.equal(steps.length,1);assert.equal(steps[0].replies,0);
    assert.equal(steps[0].blocked_question,bad.question);
    console.log('Detected prerequisite:',steps[0].title,steps[0].question);
    assert.equal((await request('POST',{action:'remove',nodeId:gap})).status,200);
    assert.equal((await request('POST',again)).body.prerequisiteId,undefined);
    if(!process.env.SAGE_REAL_CODEX){
     assert.equal((await request('POST',{...answer,text:'assessment-failure'})).status,200);
     const blocked={...answer,nodeId:root,text:'I cannot get started with area.'};
     assert.equal((await request('POST',{...blocked,hint:true})).body.prerequisiteId,undefined);
     assert.ok((await request('POST',blocked)).body.prerequisiteId);
    }
    console.log('Passed: automatic diagnosis, correct low-confidence answer, retry, reuse, removal.');
    console.log('Passed: one prerequisite, repeat, nested removal, restore, reply counts, confidence and completion.');
  } catch (error) { console.error(error); process.exitCode=1; }
  finally { if(server) await new Promise(resolve => server.close(resolve)); await app.close(); fs.rmSync(temp,{recursive:true,force:true}); }
})();
