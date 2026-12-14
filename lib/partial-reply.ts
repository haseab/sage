// Read only the root message string from an unfinished structured response.
// Never expose the next question, nested branch text, or raw JSON to the reader.
export function partialGuide(source:string):{text:string;complete:boolean}|null{
 let depth=0;
 function stringAt(start:number){
  let value='',i=start+1;
  for(;i<source.length;i++){
   const ch=source[i];if(ch==='"')return {value,end:i+1,complete:true};
   if(ch!=='\\'){value+=ch;continue;}
   if(++i>=source.length)break;
   const escaped=source[i];
   if(escaped==='u'){const hex=source.slice(i+1,i+5);if(!/^[0-9a-f]{4}$/i.test(hex))break;value+=String.fromCharCode(parseInt(hex,16));i+=4;}
   else {const escapes:Record<string,string>={'"':'"','\\':'\\','/':'/','n':'\n','r':'\r','t':'\t','b':'\b','f':'\f'};value+=escapes[escaped]??escaped;}
  }
  return {value,end:i,complete:false};
 }
 for(let i=0;i<source.length;){
  const ch=source[i];
  if(ch==='"'){
   const token=stringAt(i);i=token.end;
   if(depth===1&&token.complete&&token.value==='message'){
    let j=i;while(/\s/.test(source[j]||'')&&j<source.length)j++;
    if(source[j]!==':')continue;j++;while(/\s/.test(source[j]||'')&&j<source.length)j++;
    if(source[j]==='"'){const message=stringAt(j);return {text:message.value,complete:message.complete};}
   }
  }else {if(ch==='{'||ch==='[')depth++;if(ch==='}'||ch===']')depth--;i++;}
 }
 return null;
}
