import {createServer} from 'node:http'
import {createReadStream} from 'node:fs'
import {once} from 'node:events'
import {randomUUID} from 'node:crypto'
import {chromium} from './.runtime/node_modules/playwright-core/index.mjs'

const base='.runtime/node_modules/@wllama/wllama/esm/'
const routes={'/lib.js':[base+'index.js','text/javascript'],'/lib.wasm':[base+'wasm/wllama.wasm','application/wasm'],'/model':['.runtime/model.gguf','application/octet-stream']}
let browser,page,loading,busy=false
export async function closeLocal(){
 await browser?.close()
 page=loading=browser=null
}
async function start(){
 const secret=randomUUID()
 const server=createServer((req,res)=>{
  if(req.headers['x-local']!==secret){res.writeHead(403).end();return}
  res.setHeader('Cross-Origin-Opener-Policy','same-origin')
  res.setHeader('Cross-Origin-Embedder-Policy','require-corp')
  res.setHeader('Cache-Control','no-store')
  if(req.url==='/')return res.end('<!doctype html><title>Local inference</title>')
  const file=routes[req.url]
  if(!file)return res.writeHead(404).end()
  res.setHeader('Content-Type',file[1])
  createReadStream(file[0]).on('error',()=>res.destroy()).pipe(res)
 })
 server.listen(0,'127.0.0.1')
 await once(server,'listening')
 const origin='http://127.0.0.1:'+server.address().port
 try{
  browser=await chromium.launch({channel:'chrome',headless:true})
  page=await browser.newPage({extraHTTPHeaders:{'x-local':secret},serviceWorkers:'block'})
  await page.route('**/*',r=>r.request().url().startsWith(origin+'/')?r.continue():r.abort())
  await page.goto(origin)
  await page.evaluate(async()=>{
   const {Wllama}=await import('/lib.js')
   const engine=new Wllama({default:location.origin+'/lib.wasm'})
   const model=await (await fetch('/model')).blob()
   await engine.loadModel([model],{n_ctx:4096,n_threads:4,n_batch:256,n_gpu_layers:0})
   window.engine=engine
  })
 }catch(err){await closeLocal();throw err}
 finally{server.close();server.closeAllConnections()}
}
export async function local(prompt,properties,max=250){
 if(busy)throw Error('model busy')
 busy=true
 try{
  await (loading??=start())
  return await page.evaluate(async({prompt,properties,max})=>{
   const schema={type:'object',properties,required:Object.keys(properties),additionalProperties:false}
   const result=await window.engine.createChatCompletion({
    messages:[{role:'user',content:prompt+' /no_think'}],temperature:0,max_tokens:max,
    chat_template_kwargs:{enable_thinking:false},response_format:{type:'json_schema',json_schema:{name:'result',schema,strict:true}}
   })
   return JSON.parse(result.choices[0].message.content)
  },{prompt,properties,max})
 }finally{busy=false}
}
