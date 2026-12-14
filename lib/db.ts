import { DatabaseSync } from 'node:sqlite';
import { randomUUID } from 'node:crypto';
import { codexReady } from './codex';

const db = new DatabaseSync(process.env.DATABASE_PATH || 'learning.sqlite');
db.exec(`PRAGMA busy_timeout=5000; PRAGMA journal_mode=WAL; PRAGMA foreign_keys=ON;
CREATE TABLE IF NOT EXISTS webs(id TEXT PRIMARY KEY, title TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS nodes(id TEXT PRIMARY KEY, web_id TEXT NOT NULL REFERENCES webs(id), parent_id TEXT REFERENCES nodes(id), title TEXT NOT NULL, description TEXT NOT NULL, question TEXT NOT NULL, status TEXT NOT NULL DEFAULT 'unexplored', confidence INTEGER, created_at TEXT DEFAULT CURRENT_TIMESTAMP);
CREATE TABLE IF NOT EXISTS turns(id TEXT PRIMARY KEY, node_id TEXT NOT NULL REFERENCES nodes(id), role TEXT NOT NULL, content TEXT NOT NULL, created_at TEXT DEFAULT CURRENT_TIMESTAMP);`);
const columns = db.prepare('PRAGMA table_info(turns)').all() as {name:string}[];
if (!columns.some(column => column.name === 'question')) db.exec('ALTER TABLE turns ADD COLUMN question TEXT');
if (!columns.some(column => column.name === 'images')) db.exec("ALTER TABLE turns ADD COLUMN images TEXT NOT NULL DEFAULT '[]'");
db.exec('CREATE TABLE IF NOT EXISTS images(id TEXT PRIMARY KEY,node_id TEXT NOT NULL REFERENCES nodes(id),name TEXT NOT NULL,mime TEXT NOT NULL,data BLOB NOT NULL)');
export function saveImage(nodeId:string,name:string,mime:string,data:Buffer){const id=randomUUID();db.prepare('INSERT INTO images VALUES(?,?,?,?,?)').run(id,nodeId,name,mime,data);return {id,name};}
export function getImage(id:string){return db.prepare('SELECT * FROM images WHERE id=?').get(id) as {id:string;node_id:string;name:string;mime:string;data:Uint8Array}|undefined;}


// Keep original edges intact. Descendants of a removed node connect to
// their nearest visible ancestor, even after several removals in any order.
db.exec(`
 CREATE TABLE IF NOT EXISTS removed_nodes(node_id TEXT PRIMARY KEY REFERENCES nodes(id));
 CREATE TABLE IF NOT EXISTS prerequisites(
   child_id TEXT PRIMARY KEY REFERENCES nodes(id), parent_id TEXT REFERENCES nodes(id),
   blocked_question TEXT NOT NULL, obstacle TEXT NOT NULL
 );
 CREATE VIEW IF NOT EXISTS active_nodes AS
 WITH RECURSIVE tree(id,parent_id,visible) AS (
   SELECT id,NULL,1 FROM nodes WHERE parent_id IS NULL
   UNION ALL
   SELECT n.id,CASE WHEN t.visible THEN t.id ELSE t.parent_id END,r.node_id IS NULL
   FROM nodes n JOIN tree t ON n.parent_id=t.id LEFT JOIN removed_nodes r ON n.id=r.node_id
 )
 SELECT n.id,n.web_id,t.parent_id,n.title,n.description,n.question,n.status,n.confidence,n.created_at,
        n.rowid AS seq,p.blocked_question
 FROM tree t JOIN nodes n ON n.id=t.id
 LEFT JOIN prerequisites p ON p.child_id=n.id AND p.parent_id=t.parent_id
 WHERE t.visible;
`);

export function setRemoved(id:string,remove:boolean){
 const row=db.prepare('SELECT web_id FROM nodes WHERE id=? AND parent_id IS NOT NULL').get(id) as {web_id:string}|undefined;
 if(!row)return false;
 return atomicTutorCommit(()=>{
  db.prepare(remove?'INSERT OR IGNORE INTO removed_nodes VALUES(?)':'DELETE FROM removed_nodes WHERE node_id=?').run(id);
  db.prepare('UPDATE tutor_sessions SET dirty=1 WHERE scope=?').run('web:'+row.web_id);
  return true;
 });
}
export function getState() {
 const webs = db.prepare('SELECT * FROM webs ORDER BY created_at DESC, rowid DESC').all();
 const nodes = db.prepare(`SELECT n.*, (SELECT count(*) FROM lesson_turns WHERE node_id=n.id AND role='user') AS replies
   FROM active_nodes n ORDER BY seq`).all();
 const removed=db.prepare('SELECT n.id,n.web_id,n.title FROM removed_nodes r JOIN nodes n ON n.id=r.node_id ORDER BY r.rowid DESC').all();
 const turns = db.prepare('SELECT * FROM lesson_turns WHERE node_id IN (SELECT id FROM active_nodes) ORDER BY created_at, seq').all();
 const hints=db.prepare('SELECT id,node_id,question_id,content FROM question_hints WHERE node_id IN (SELECT id FROM active_nodes) ORDER BY rowid').all();
 return { webs, nodes, removed, turns, hints, configured: codexReady() };
}
export function findPrerequisite(parent:string,question:string,obstacle:string){
 return db.prepare(`SELECT n.id FROM prerequisites p JOIN active_nodes n ON n.id=p.child_id
   WHERE p.parent_id=? AND p.blocked_question=? AND p.obstacle=? LIMIT 1`).get(parent,question,obstacle) as {id:string}|undefined;
}
export function savePrerequisite(parent:string,question:string,obstacle:string,step:{title:string;description:string;question:string}){
 const existing=db.prepare(`SELECT id FROM active_nodes WHERE parent_id=? AND
   (lower(trim(question))=lower(?) OR (lower(trim(title))=lower(?) AND blocked_question IS NULL))
   ORDER BY seq LIMIT 1`).get(parent,step.question,step.title) as {id:string}|undefined;
 const id=existing?.id??addNode(parent,step.title,step.description,step.question);
 db.prepare('INSERT OR REPLACE INTO prerequisites VALUES(?,?,?,?)').run(id,parent,question,obstacle);
 return id;
}
export function seed() {
 if ((db.prepare('SELECT count(*) AS count FROM webs').get() as {count:number}).count) return;
 const web = randomUUID(); const root = randomUUID();
 db.prepare('INSERT INTO webs(id,title) VALUES (?,?)').run(web, 'What made transistor miniaturization possible?');
 const insert = db.prepare('INSERT INTO nodes(id,web_id,parent_id,title,description,question) VALUES (?,?,?,?,?,?)');
 insert.run(root,web,null,'What made transistor miniaturization possible?','Trace the problems, choices, and breakthroughs behind miniaturization.','What would change if each switch on a chip occupied half the area?');

}
export function addWeb(title:string) { const id=randomUUID(), node=randomUUID(); db.prepare('INSERT INTO webs(id,title) VALUES (?,?)').run(id,title); db.prepare('INSERT INTO nodes(id,web_id,parent_id,title,description,question) VALUES (?,?,?,?,?,?)').run(node,id,null,title,'Start with what you already know, then follow the assumptions that matter.',`What is your current understanding of ${title}?`); return node; }
export function addNode(parentId:string,title:string,description:string,question:string) { const p=db.prepare('SELECT web_id FROM nodes WHERE id=?').get(parentId) as {web_id:string}|undefined; if(!p) throw Error('Node not found'); const id=randomUUID(); db.prepare('INSERT INTO nodes(id,web_id,parent_id,title,description,question) VALUES (?,?,?,?,?,?)').run(id,p.web_id,parentId,title,description,question); return id; }
export function getNode(id:string) { return db.prepare('SELECT * FROM active_nodes WHERE id=?').get(id) as {blocked_question:string|null;id:string;web_id:string;parent_id:string|null;title:string;description:string;question:string;status:string;confidence:number|null}|undefined; }
export function getTurns(id:string) { return db.prepare('SELECT id,role,content,images FROM lesson_turns WHERE node_id=? ORDER BY created_at,seq').all(id); }
export function saveTurn(id:string,role:string,content:string,question?:string,turnId?:string,images:string[]=[]) { db.prepare('INSERT OR IGNORE INTO turns(id,node_id,role,content,question,images) VALUES (?,?,?,?,?,?)').run(turnId || randomUUID(),id,role,content,question || null,JSON.stringify(images)); }
export function updateNode(id:string,confidence:number,status:string) { db.prepare('UPDATE nodes SET confidence=?, status=? WHERE id=?').run(confidence,status,id); }
seed();

// Private local request diagnostics. Learning turns and images have independent retention.
db.exec('CREATE TABLE IF NOT EXISTS response_traces(id TEXT PRIMARY KEY,created_at TEXT NOT NULL,action TEXT NOT NULL,node_id TEXT,status TEXT NOT NULL,events TEXT NOT NULL,metadata TEXT NOT NULL,input TEXT,client TEXT NOT NULL DEFAULT \'{}\')');
export function insertTrace(id:string,action:string,nodeId:string|null){db.prepare('INSERT INTO response_traces(id,created_at,action,node_id,status,events,metadata) VALUES(?,?,?,?,?,?,?)').run(id,new Date().toISOString(),action,nodeId,'running','[]','{}');db.exec('DELETE FROM response_traces WHERE id IN (SELECT id FROM response_traces ORDER BY created_at DESC LIMIT -1 OFFSET 100)');}
export function updateTrace(id:string,field:'events'|'metadata'|'input'|'client'|'status',value:string){db.prepare(`UPDATE response_traces SET ${field}=? WHERE id=?`).run(value,id);}
export function readTraces(id?:string){const rows=id?db.prepare('SELECT * FROM response_traces WHERE id=?').all(id):db.prepare('SELECT id,created_at,action,node_id,status,events,metadata,client FROM response_traces ORDER BY created_at DESC LIMIT 100').all();return rows.map((row:any)=>({id:row.id,createdAt:row.created_at,action:row.action,nodeId:row.node_id,status:row.status,elapsedMs:row.status==='running'?Math.max(0,Date.now()-Date.parse(row.created_at)):(JSON.parse(row.events).at(-1)?.ms||0),events:JSON.parse(row.events),metadata:JSON.parse(row.metadata),client:JSON.parse(row.client),...(row.input?{input:JSON.parse(row.input)}:{})}));}
export function getChildTitles(id:string){return (db.prepare('SELECT title FROM active_nodes WHERE parent_id=? ORDER BY seq').all(id) as {title:string}[]).map(node=>node.title);}

// Codex conversation pointers; the learning history above remains authoritative.
db.exec(`CREATE TABLE IF NOT EXISTS tutor_sessions(scope TEXT PRIMARY KEY,thread_id TEXT NOT NULL,profile TEXT NOT NULL,dirty INTEGER NOT NULL DEFAULT 0,images TEXT NOT NULL DEFAULT '[]',updated_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP)`);
const replyColumns=db.prepare('PRAGMA table_info(turns)').all() as {name:string}[];
if(!replyColumns.some(column=>column.name==='reply_to'))db.exec('ALTER TABLE turns ADD COLUMN reply_to TEXT');
db.exec("CREATE UNIQUE INDEX IF NOT EXISTS tutor_reply_once ON turns(reply_to) WHERE role='assistant' AND reply_to IS NOT NULL");
export type TutorSession={scope:string;thread_id:string;profile:string;dirty:number;images:string};
export function getTutorSession(scope:string){return db.prepare('SELECT * FROM tutor_sessions WHERE scope=?').get(scope) as TutorSession|undefined;}
export function putTutorSession(scope:string,threadId:string,profile:string,dirty:number,images:string[]){db.prepare(`INSERT INTO tutor_sessions(scope,thread_id,profile,dirty,images) VALUES(?,?,?,?,?) ON CONFLICT(scope) DO UPDATE SET thread_id=excluded.thread_id,profile=excluded.profile,dirty=excluded.dirty,images=excluded.images,updated_at=CURRENT_TIMESTAMP`).run(scope,threadId,profile,dirty,JSON.stringify(images));}
export function getTutorReply(requestId:string){const row=db.prepare("SELECT node_id,content FROM turns WHERE role='assistant' AND reply_to=?").get(requestId) as {node_id:string;content:string}|undefined;return row;}
export function saveTutorReply(nodeId:string,content:string,requestId:string){db.prepare("INSERT INTO turns(id,node_id,role,content,reply_to) VALUES(?,?,'assistant',?,?)").run(randomUUID(),nodeId,content,requestId);}
export function atomicTutorCommit<T>(commit:()=>T):T{db.exec('BEGIN IMMEDIATE');try{const result=commit();db.exec('COMMIT');return result;}catch(e){db.exec('ROLLBACK');throw e;}}
export function getExplorationHistory(webId:string,excludeId?:string){return db.prepare(`SELECT t.id,t.node_id,t.role,t.content,t.question,t.images,n.title AS topic FROM lesson_turns t JOIN active_nodes n ON n.id=t.node_id WHERE n.web_id=? AND t.id<>? ORDER BY t.seq DESC LIMIT 14`).all(webId,excludeId||'').reverse();}
export function getSavedTurn(id:string){return db.prepare('SELECT node_id,role,content,question,images FROM turns WHERE id=?').get(id) as {node_id:string;role:string;content:string;question:string|null;images:string}|undefined;}
export function getWebTitle(id:string){return (db.prepare('SELECT title FROM webs WHERE id=?').get(id) as {title:string}|undefined)?.title||'';}

export function assessmentContext(id:string,requestId:string){
 const previousAttempts=db.prepare(`SELECT question,substr(content,1,1200) AS answer FROM lesson_turns
  WHERE node_id=? AND role='user' AND id<>? ORDER BY seq DESC LIMIT 3`).all(id,requestId).reverse() as {question:string;answer:string}[];
 const removed=db.prepare(`SELECT title FROM nodes JOIN removed_nodes ON node_id=id WHERE parent_id=?`).all(id).map(row=>String(row.title));
 const ancestors=db.prepare(`WITH RECURSIVE path(id,parent_id,title) AS (
  SELECT id,parent_id,title FROM active_nodes WHERE id=?
  UNION ALL SELECT n.id,n.parent_id,n.title FROM active_nodes n JOIN path ON n.id=path.parent_id
 ) SELECT title FROM path`).all(id).map(row=>String(row.title));
 return {previousAttempts,removed,ancestors};
}

// Called inside the tutor's transaction. Never overwrite another prerequisite's return path.
export function linkAutomaticStep(parent:string,question:string,step:{title:string;description:string;question:string},excluded:string[]){
 const key=(text:string)=>text.normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]/gu,'');
 const title=key(step.title),prompt=key(step.question);
 if(!title||!prompt||prompt===key(question)||excluded.some(name=>key(name)===title))return;
 const children=db.prepare(`SELECT n.id,n.title,n.question,r.node_id AS removed FROM nodes n
  LEFT JOIN removed_nodes r ON r.node_id=n.id WHERE n.parent_id=?`).all(parent);
 const matches=children.filter(row=>key(String(row.title))===title||key(String(row.question))===prompt);
 if(matches.some(row=>row.removed))return;
 if(matches.length)return String(matches[0].id);
 return savePrerequisite(parent,question,'',step);
}


// A question belongs to the assistant turn presenting it, or the node itself
// for its opening question. Identical wording on later turns stays separate.
db.exec(`
 CREATE TABLE IF NOT EXISTS question_hints(
  id TEXT PRIMARY KEY,node_id TEXT NOT NULL REFERENCES nodes(id),
  question_id TEXT NOT NULL,content TEXT NOT NULL,legacy_reply TEXT UNIQUE
 );
 CREATE INDEX IF NOT EXISTS hints_by_question ON question_hints(node_id,question_id);
 CREATE VIEW IF NOT EXISTS lesson_turns AS
 SELECT t.*,t.rowid AS seq FROM turns t
 WHERE NOT EXISTS(SELECT 1 FROM question_hints h WHERE h.id=t.id OR h.legacy_reply=t.id);
`);
export function getHints(nodeId:string,questionId:string){
 return db.prepare('SELECT id,node_id,question_id,content FROM question_hints WHERE node_id=? AND question_id=? ORDER BY rowid').all(nodeId,questionId);
}
export function saveHint(nodeId:string,questionId:string,content:string){
 const id=randomUUID();
 db.prepare('INSERT INTO question_hints(id,node_id,question_id,content) VALUES(?,?,?,?)').run(id,nodeId,questionId,content);
 return {id,node_id:nodeId,question_id:questionId,content};
}

// Retain the original records for recovery. Import consecutive old Hint
// button clicks in order, anchoring all of them to the same real question.
atomicTutorCommit(()=>{
 const pairs=db.prepare(`SELECT u.id,u.node_id,u.seq,a.id AS reply,json_extract(a.content,'$.message') AS hint
  FROM lesson_turns u JOIN turns a ON a.reply_to=u.id AND a.node_id=u.node_id
  WHERE u.role='user' AND u.content=? AND a.role='assistant' AND json_valid(a.content)
  ORDER BY u.seq`).all('Please give me a small hint without giving away the answer.');
 for(const pair of pairs){
  if(typeof pair.hint!=='string'||!pair.hint.trim())continue;
  const previous=db.prepare("SELECT id FROM lesson_turns WHERE node_id=? AND role='assistant' AND seq<? ORDER BY seq DESC LIMIT 1").get(pair.node_id,pair.seq);
  db.prepare('INSERT INTO question_hints VALUES(?,?,?,?,?)').run(pair.id,pair.node_id,previous?.id??pair.node_id,pair.hint,pair.reply);
  db.prepare("UPDATE tutor_sessions SET dirty=1 WHERE scope='web:'||(SELECT web_id FROM nodes WHERE id=?)").run(pair.node_id);
 }
});
