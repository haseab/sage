export async function readImage(file:File){
 if(file.size>8*1024*1024)throw Error('Choose an image under 8 MB.');
 const data=Buffer.from(await file.arrayBuffer());
 const mime=data.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10]))?'image/png':data[0]===255&&data[1]===216&&data[2]===255?'image/jpeg':data.toString('ascii',0,4)==='RIFF'&&data.toString('ascii',8,12)==='WEBP'?'image/webp':null;
 if(!mime)throw Error('Choose a PNG, JPEG, or WebP image.');
 return {data,mime,name:file.name.slice(0,180)};
}
