// A standards-compatible, stored ZIP: attachments keep their original bytes.
// Reading intentionally accepts only this application's uncompressed archives.
const encoder=new TextEncoder(), decoder=new TextDecoder('utf-8',{fatal:true});
const table=Uint32Array.from({length:256},(_,i)=>{let c=i;for(let j=0;j<8;j++)c=c&1?0xedb88320^(c>>>1):c>>>1;return c>>>0;});
export function crc32(bytes:Uint8Array){let crc=0xffffffff;for(const byte of bytes)crc=table[(crc^byte)&255]^(crc>>>8);return (crc^0xffffffff)>>>0;}
function header(size:number){const bytes=new Uint8Array(size);return {bytes,view:new DataView(bytes.buffer)};}
export function zipFiles(files:Map<string,Uint8Array>):Uint8Array{
 if(files.size>65535)throw Error('파일이 너무 많아요. 기간을 나눠 내보내 주세요.');
 const chunks:Uint8Array[]=[],central:Uint8Array[]=[];let offset=0;
 for(const [name,bytes] of files){
  const path=encoder.encode(name),crc=crc32(bytes),local=header(30+path.length);
  local.view.setUint32(0,0x04034b50,true);local.view.setUint16(4,20,true);local.view.setUint16(6,0x800,true);local.view.setUint16(12,33,true);
  local.view.setUint32(14,crc,true);local.view.setUint32(18,bytes.length,true);local.view.setUint32(22,bytes.length,true);local.view.setUint16(26,path.length,true);local.bytes.set(path,30);
  const index=header(46+path.length);index.view.setUint32(0,0x02014b50,true);index.view.setUint16(4,20,true);index.view.setUint16(6,20,true);index.view.setUint16(8,0x800,true);index.view.setUint16(14,33,true);index.view.setUint32(16,crc,true);index.view.setUint32(20,bytes.length,true);index.view.setUint32(24,bytes.length,true);index.view.setUint16(28,path.length,true);index.view.setUint32(42,offset,true);index.bytes.set(path,46);
  chunks.push(local.bytes,bytes);central.push(index.bytes);offset+=local.bytes.length+bytes.length;
 }
 const size=central.reduce((n,b)=>n+b.length,0),end=header(22);end.view.setUint32(0,0x06054b50,true);end.view.setUint16(8,files.size,true);end.view.setUint16(10,files.size,true);end.view.setUint32(12,size,true);end.view.setUint32(16,offset,true);
 const result=new Uint8Array(offset+size+22);let at=0;for(const chunk of [...chunks,...central,end.bytes]){result.set(chunk,at);at+=chunk.length;}return result;
}
export function unzipFiles(bytes:Uint8Array):Map<string,Uint8Array>{
 const files=new Map<string,Uint8Array>(),view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);
 const invalid=()=>{throw Error('원본 내보내기 ZIP이 아니거나 파일이 손상됐어요. 다시 내보내 주세요.');};
 if(bytes.length<22)return invalid();
 const end=bytes.length-22;if(view.getUint32(end,true)!==0x06054b50||view.getUint16(end+4,true)||view.getUint16(end+6,true)||view.getUint16(end+20,true))return invalid();
 const count=view.getUint16(end+10,true),central=view.getUint32(end+16,true);let at=0,index=central;
 if(central+view.getUint32(end+12,true)!==end)return invalid();
 for(let i=0;i<count;i++){
  if(at+30>central||index+46>end||view.getUint32(at,true)!==0x04034b50||view.getUint32(index,true)!==0x02014b50||view.getUint16(at+8,true)!==0||view.getUint16(at+6,true)!==0x800)return invalid();
  const size=view.getUint32(at+18,true),length=view.getUint16(at+26,true),extra=view.getUint16(at+28,true),start=at+30+length+extra,finish=start+size;
  if(finish>central||size!==view.getUint32(at+22,true)||index+46+length>end||view.getUint32(index+42,true)!==at||view.getUint32(index+20,true)!==size)return invalid();
  const name=decoder.decode(bytes.subarray(at+30,at+30+length)),data=bytes.subarray(start,finish);
  if(!name||name.startsWith('/')||name.split('/').includes('..')||name.includes('\\')||files.has(name)||crc32(data)!==view.getUint32(at+14,true)||decoder.decode(bytes.subarray(index+46,index+46+view.getUint16(index+28,true)))!==name)return invalid();
  files.set(name,data);at=finish;index+=46+view.getUint16(index+28,true)+view.getUint16(index+30,true)+view.getUint16(index+32,true);
 }
 if(at!==central||index!==end)return invalid();return files;
}
