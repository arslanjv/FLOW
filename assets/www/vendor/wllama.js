var WllamaLib=(()=>{var de=Object.defineProperty;var Ct=Object.getOwnPropertyDescriptor;var Pt=Object.getOwnPropertyNames;var Ft=Object.prototype.hasOwnProperty;var Tt=(t,e)=>{for(var r in e)de(t,r,{get:e[r],enumerable:!0})},It=(t,e,r,n)=>{if(e&&typeof e=="object"||typeof e=="function")for(let s of Pt(e))!Ft.call(t,s)&&s!==r&&de(t,s,{get:()=>e[s],enumerable:!(n=Ct(e,s))||n.enumerable});return t};var Ut=t=>It(de({},"__esModule",{value:!0}),t);var Hn={};Tt(Hn,{CacheManager:()=>wt,DOWNLOAD_CONFIG:()=>se,LogLevel:()=>kt,LoggerWithoutDebug:()=>Cn,Model:()=>oe,ModelManager:()=>Ee,ModelValidationStatus:()=>bt,POLYFILL_ETAG:()=>gt,Wllama:()=>In,WllamaAbortError:()=>ee,WllamaError:()=>_,WllamaRealtimeSession:()=>Nt,WllamaRuntimeError:()=>Me,decodeRealtimeAudio:()=>Pn,encodeRealtimeAudio:()=>Mt,getHFFileSHA256:()=>_t,getHFModelSource:()=>pt,getVideoSampleTimes:()=>St,isValidGgufFile:()=>dt,sampleVideo:()=>Gn,sampleVideoFrames:()=>xt,videoToMessageContent:()=>Bn});var Lt=Object.defineProperty,Dt=Object.defineProperties,qt=Object.getOwnPropertyDescriptors,ae=Object.getOwnPropertySymbols,Ve=Object.prototype.hasOwnProperty,Ke=Object.prototype.propertyIsEnumerable,be=(t,e)=>(e=Symbol[t])?e:Symbol.for("Symbol."+t),Ot=Math.pow,ve=(t,e,r)=>e in t?Lt(t,e,{enumerable:!0,configurable:!0,writable:!0,value:r}):t[e]=r,A=(t,e)=>{for(var r in e||(e={}))Ve.call(e,r)&&ve(t,r,e[r]);if(ae)for(var r of ae(e))Ke.call(e,r)&&ve(t,r,e[r]);return t},q=(t,e)=>Dt(t,qt(e)),Re=(t,e)=>{var r={};for(var n in t)Ve.call(t,n)&&e.indexOf(n)<0&&(r[n]=t[n]);if(t!=null&&ae)for(var n of ae(t))e.indexOf(n)<0&&Ke.call(t,n)&&(r[n]=t[n]);return r},f=(t,e,r)=>ve(t,typeof e!="symbol"?e+"":e,r),d=(t,e,r)=>new Promise((n,s)=>{var a=c=>{try{o(r.next(c))}catch(i){s(i)}},l=c=>{try{o(r.throw(c))}catch(i){s(i)}},o=c=>c.done?n(c.value):Promise.resolve(c.value).then(a,l);o((r=r.apply(t,e)).next())}),J=function(t,e){this[0]=t,this[1]=e},Ae=(t,e,r)=>{var n=(l,o,c,i)=>{try{var h=r[l](o),w=(o=h.value)instanceof J,y=h.done;Promise.resolve(w?o[0]:o).then(p=>w?n(l==="return"?l:"next",o[1]?{done:p.done,value:p.value}:p,c,i):c({value:p,done:y})).catch(p=>n("throw",p,c,i))}catch(p){i(p)}},s=l=>a[l]=o=>new Promise((c,i)=>n(l,o,c,i)),a={};return r=r.apply(t,e),a[be("asyncIterator")]=()=>a,s("next"),s("throw"),s("return"),a},Qe=(t,e,r)=>(e=t[be("asyncIterator")])?e.call(t):(t=t[be("iterator")](),e={},r=(n,s)=>(s=t[n])&&(e[n]=a=>new Promise((l,o,c)=>(a=s.call(t,a),c=a.done,Promise.resolve(a.value).then(i=>l({value:i,done:c}),o)))),r("next"),r("return"),e),Xe={maxFileSize:4*1024*1024*1024-1,shardSize:2*1024*1024*1024},Ze=1179993927,et="general.alignment",Wt="split.no",tt="split.count",zt="split.tensors.count",jt={0:1,1:1,2:2,3:2,4:4,5:4,6:4,7:1,10:8,11:8,12:8},nt=class extends Error{},$t=class{constructor(t){this.bytes=t,f(this,"pos",0),f(this,"view"),this.view=new DataView(t.buffer,t.byteOffset,t.byteLength)}need(t){if(this.pos+t>this.bytes.byteLength)throw new nt}u32(){this.need(4);let t=this.view.getUint32(this.pos,!0);return this.pos+=4,t}u16(){this.need(2);let t=this.view.getUint16(this.pos,!0);return this.pos+=2,t}u64(){this.need(8);let t=Number(this.view.getBigUint64(this.pos,!0));return this.pos+=8,t}skip(t){this.need(t),this.pos+=t}str(){let t=this.u64();this.need(t);let e=new TextDecoder().decode(this.bytes.subarray(this.pos,this.pos+t));return this.pos+=t,e}skipValue(t){if(t===8)this.skip(this.u64());else if(t===9){let e=this.u32(),r=this.u64();if(e===8||e===9)for(let n=0;n<r;n++)this.skipValue(e);else this.skip(r*this.typeSize(e))}else this.skip(this.typeSize(t))}slice(t){return this.bytes.slice(t,this.pos)}typeSize(t){let e=jt[t];if(e===void 0)throw new Error(`Unknown GGUF type ${t}`);return e}},Gt=t=>{let e=new $t(t);if(e.u32()!==Ze)throw new Error("Not a GGUF file");let r=e.u32();if(r<2)throw new Error(`Unsupported GGUF version ${r}`);let n=e.u64(),s=e.u64(),a=[],l=32,o=0,c="",i="";for(let y=0;y<s;y++){let p=e.pos,u=e.str(),m=e.u32();u===et&&m===4?l=e.u32():u===tt&&m===2?o=e.u16():u==="general.architecture"&&m===8?c=e.str():u==="general.type"&&m===8?i=e.str():e.skipValue(m),a.push({key:u,raw:e.slice(p)})}let h=[];for(let y=0;y<n;y++){let p=e.pos,u=e.str(),m=e.u32();e.skip(m*8+4);let v=e.slice(p);h.push({name:u,raw:v,offset:e.u64()})}let w=Math.ceil(e.pos/l)*l;return{version:r,splitCount:o,arch:c,type:i,kvs:a,tensors:h,alignment:l,dataStart:w}},rt=t=>d(void 0,null,function*(){let e=8388608;for(;;){e=Math.min(e,t.size);let r=new Uint8Array(yield t.slice(0,e).arrayBuffer());try{return Gt(r)}catch(n){if(!(n instanceof nt)||e===t.size)throw n;e*=4}}}),Bt=t=>d(void 0,null,function*(){let e=yield rt(t);return{arch:e.arch,type:e.type,splitCount:e.splitCount,tensorNames:e.tensors.map(r=>r.name)}}),Ht=class{constructor(){f(this,"parts",[]),f(this,"length",0)}bytes(t){this.parts.push(t),this.length+=t.byteLength}num(t,e,r){let n=new Uint8Array(e);r(new DataView(n.buffer)),this.bytes(n)}u16(t){this.num(t,2,e=>e.setUint16(0,t,!0))}u32(t){this.num(t,4,e=>e.setUint32(0,t,!0))}i32(t){this.num(t,4,e=>e.setInt32(0,t,!0))}u64(t){this.num(t,8,e=>e.setBigUint64(0,BigInt(t),!0))}str(t){let e=new TextEncoder().encode(t);this.u64(e.byteLength),this.bytes(e)}finish(t){let e=Math.ceil(this.length/t)*t,r=new Uint8Array(e),n=0;for(let s of this.parts)r.set(s,n),n+=s.byteLength;return r}},Jt=t=>d(void 0,null,function*(){let{maxFileSize:e,shardSize:r}=Xe;if(t.size<e)return[t];let n=yield rt(t);if(n.splitCount>1)throw new Error("A shard of a split GGUF is bigger than 4GB, please split the model into smaller shards");let{tensors:s,alignment:a,dataStart:l}=n,o=t.size-l,c=[],i=0;s.forEach((p,u)=>{let m=u+1<s.length?s[u+1].offset:o;if(m<p.offset||u===0&&p.offset!==0)throw new Error("GGUF tensors are not stored in order");(c.length===0||m-i>r)&&(c.push([]),i=p.offset),c[c.length-1].push(p)});let h=n.kvs.find(p=>p.key===et),w=(t.name||"model").replace(/\.gguf$/i,""),y=p=>String(p).padStart(5,"0");return c.map((p,u)=>{let m=p[0].offset,v=u+1<c.length?c[u+1][0].offset:o,g=u===0?n.kvs.filter(U=>!U.key.startsWith("split.")):h?[h]:[],b=new Ht;b.u32(Ze),b.u32(n.version),b.u64(p.length),b.u64(g.length+3);for(let U of g)b.bytes(U.raw);b.str(Wt),b.u32(2),b.u16(u),b.str(tt),b.u32(2),b.u16(c.length),b.str(zt),b.u32(5),b.i32(s.length);for(let U of p)b.bytes(U.raw),b.u64(U.offset-m);let R=b.finish(a),I=t.slice(l+m,l+v);return new File([R,I],`${w}-${y(u+1)}-of-${y(c.length)}.gguf`)})}),st=1,at={erro_evt:{name:"erro_evt",structName:"glue_msg_error",className:"GlueMsgError",fields:[{type:"str",name:"message",isNullable:!1}]},load_req:{name:"load_req",structName:"glue_msg_load_req",className:"GlueMsgLoadReq",fields:[{type:"arr_str",name:"model_paths",isNullable:!1},{type:"str",name:"mmproj_path",isNullable:!0},{type:"bool",name:"n_ctx_auto",isNullable:!1},{type:"bool",name:"use_mmap",isNullable:!1},{type:"bool",name:"use_mlock",isNullable:!1},{type:"int",name:"n_gpu_layers",isNullable:!1},{type:"bool",name:"token_embd_on_gpu",isNullable:!0},{type:"int",name:"rpc_mem_max",isNullable:!0},{type:"int",name:"n_ctx",isNullable:!1},{type:"int",name:"n_threads",isNullable:!1},{type:"str",name:"model_alias",isNullable:!0},{type:"int",name:"log_level",isNullable:!0},{type:"bool",name:"embeddings",isNullable:!0},{type:"bool",name:"offload_kqv",isNullable:!0},{type:"int",name:"n_batch",isNullable:!0},{type:"int",name:"n_ubatch",isNullable:!0},{type:"int",name:"n_parallel",isNullable:!0},{type:"str",name:"pooling_type",isNullable:!0},{type:"str",name:"rope_scaling_type",isNullable:!0},{type:"float",name:"rope_freq_base",isNullable:!0},{type:"float",name:"rope_freq_scale",isNullable:!0},{type:"float",name:"yarn_ext_factor",isNullable:!0},{type:"float",name:"yarn_attn_factor",isNullable:!0},{type:"float",name:"yarn_beta_fast",isNullable:!0},{type:"float",name:"yarn_beta_slow",isNullable:!0},{type:"int",name:"yarn_orig_ctx",isNullable:!0},{type:"str",name:"cache_type_k",isNullable:!0},{type:"str",name:"cache_type_v",isNullable:!0},{type:"bool",name:"kv_unified",isNullable:!0},{type:"bool",name:"flash_attn",isNullable:!0},{type:"bool",name:"swa_full",isNullable:!0},{type:"int",name:"n_ctx_checkpoints",isNullable:!0},{type:"int",name:"checkpoint_min_step",isNullable:!0},{type:"str",name:"chat_template",isNullable:!0},{type:"bool",name:"jinja",isNullable:!0},{type:"arr_str",name:"default_template_kwargs_keys",isNullable:!0},{type:"arr_str",name:"default_template_kwargs_vals",isNullable:!0},{type:"bool",name:"reasoning",isNullable:!0},{type:"int",name:"image_min_tokens",isNullable:!0},{type:"int",name:"image_max_tokens",isNullable:!0},{type:"bool",name:"warmup",isNullable:!0},{type:"bool",name:"no_kv_offload",isNullable:!0},{type:"bool",name:"mmproj_offload",isNullable:!0},{type:"bool",name:"cont_batching",isNullable:!0},{type:"int",name:"n_keep",isNullable:!0},{type:"bool",name:"ctx_shift",isNullable:!0},{type:"bool",name:"cache_idle_slots",isNullable:!0},{type:"int",name:"n_cache_reuse",isNullable:!0},{type:"arr_str",name:"lora_paths",isNullable:!0},{type:"arr_float",name:"lora_scales",isNullable:!0},{type:"bool",name:"lora_init_without_apply",isNullable:!0},{type:"str",name:"spec_draft_model",isNullable:!0},{type:"int",name:"spec_draft_ngl",isNullable:!0},{type:"int",name:"spec_draft_n_max",isNullable:!0},{type:"int",name:"spec_draft_n_min",isNullable:!0},{type:"float",name:"spec_draft_p_min",isNullable:!0},{type:"int",name:"spec_draft_threads",isNullable:!0},{type:"int",name:"spec_draft_threads_batch",isNullable:!0},{type:"str",name:"spec_type",isNullable:!0},{type:"int",name:"spec_ngram_simple_size_n",isNullable:!0},{type:"int",name:"spec_ngram_simple_size_m",isNullable:!0},{type:"int",name:"spec_ngram_simple_min_hits",isNullable:!0},{type:"int",name:"spec_ngram_mod_n_min",isNullable:!0},{type:"int",name:"spec_ngram_mod_n_max",isNullable:!0},{type:"int",name:"spec_ngram_mod_n_match",isNullable:!0},{type:"arr_str",name:"kv_overrides_keys",isNullable:!0},{type:"arr_str",name:"kv_overrides_vals",isNullable:!0},{type:"int",name:"reasoning_budget_tokens",isNullable:!0},{type:"str",name:"reasoning_budget_message",isNullable:!0},{type:"str",name:"reasoning_format",isNullable:!0},{type:"bool",name:"skip_chat_parsing",isNullable:!0},{type:"bool",name:"prefill_assistant",isNullable:!0}]},load_res:{name:"load_res",structName:"glue_msg_load_res",className:"GlueMsgLoadRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"int",name:"n_rpc_workers",isNullable:!1},{type:"int",name:"n_ctx",isNullable:!1},{type:"int",name:"n_batch",isNullable:!1},{type:"int",name:"n_ubatch",isNullable:!1},{type:"int",name:"n_vocab",isNullable:!1},{type:"int",name:"n_ctx_train",isNullable:!1},{type:"int",name:"n_embd",isNullable:!1},{type:"int",name:"n_layer",isNullable:!1},{type:"arr_str",name:"metadata_key",isNullable:!1},{type:"arr_str",name:"metadata_val",isNullable:!1},{type:"int",name:"token_bos",isNullable:!1},{type:"int",name:"token_eos",isNullable:!1},{type:"int",name:"token_eot",isNullable:!1},{type:"arr_int",name:"list_tokens_eog",isNullable:!1},{type:"bool",name:"add_bos_token",isNullable:!1},{type:"bool",name:"add_eos_token",isNullable:!1},{type:"bool",name:"has_encoder",isNullable:!1},{type:"int",name:"token_decoder_start",isNullable:!1},{type:"str",name:"media_marker",isNullable:!1},{type:"bool",name:"has_image_input",isNullable:!1},{type:"bool",name:"has_audio_input",isNullable:!1},{type:"bool",name:"has_video_input",isNullable:!1},{type:"bool",name:"has_audio_output",isNullable:!1},{type:"bool",name:"has_chat",isNullable:!1},{type:"bool",name:"has_audio_stream",isNullable:!1},{type:"bool",name:"has_live_asr",isNullable:!1},{type:"bool",name:"has_audio_duplex",isNullable:!1},{type:"int",name:"audio_input_rate",isNullable:!1},{type:"int",name:"audio_output_rate",isNullable:!1},{type:"int",name:"audio_output_channels",isNullable:!1},{type:"arr_str",name:"audio_voices",isNullable:!1}]},cmpl_req:{name:"cmpl_req",structName:"glue_msg_completion_req",className:"GlueMsgCompletionReq",fields:[{type:"bool",name:"is_chat",isNullable:!1},{type:"bool",name:"is_asr",isNullable:!1},{type:"str",name:"data_json",isNullable:!1},{type:"arr_raw",name:"files",isNullable:!1}]},cmpl_res:{name:"cmpl_res",structName:"glue_msg_completion_res",className:"GlueMsgCompletionRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},embd_req:{name:"embd_req",structName:"glue_msg_embedding_req",className:"GlueMsgEmbeddingReq",fields:[{type:"str",name:"data_json",isNullable:!1},{type:"arr_raw",name:"files",isNullable:!1}]},embd_res:{name:"embd_res",structName:"glue_msg_embedding_res",className:"GlueMsgEmbeddingRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},rrnk_req:{name:"rrnk_req",structName:"glue_msg_rerank_req",className:"GlueMsgRerankReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},rrnk_res:{name:"rrnk_res",structName:"glue_msg_rerank_res",className:"GlueMsgRerankRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},sys1_req:{name:"sys1_req",structName:"glue_msg_systemone_req",className:"GlueMsgSystemoneReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},sys1_res:{name:"sys1_res",structName:"glue_msg_systemone_res",className:"GlueMsgSystemoneRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},tts__req:{name:"tts__req",structName:"glue_msg_tts_req",className:"GlueMsgTtsReq",fields:[{type:"str",name:"data_json",isNullable:!1},{type:"arr_raw",name:"files",isNullable:!1}]},tts__res:{name:"tts__res",structName:"glue_msg_tts_res",className:"GlueMsgTtsRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},rtst_req:{name:"rtst_req",structName:"glue_msg_realtime_start_req",className:"GlueMsgRealtimeStartReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},rtst_res:{name:"rtst_res",structName:"glue_msg_realtime_start_res",className:"GlueMsgRealtimeStartRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"req_id",isNullable:!1}]},rtsd_req:{name:"rtsd_req",structName:"glue_msg_realtime_send_req",className:"GlueMsgRealtimeSendReq",fields:[{type:"int",name:"req_id",isNullable:!1},{type:"str",name:"data_json",isNullable:!1}]},rtsd_res:{name:"rtsd_res",structName:"glue_msg_realtime_send_res",className:"GlueMsgRealtimeSendRes",fields:[{type:"bool",name:"success",isNullable:!1}]},gres_req:{name:"gres_req",structName:"glue_msg_get_result_req",className:"GlueMsgGetResultReq",fields:[{type:"int",name:"req_id",isNullable:!1}]},gres_res:{name:"gres_res",structName:"glue_msg_get_result_res",className:"GlueMsgGetResultRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"bool",name:"has_more",isNullable:!1},{type:"bool",name:"is_error",isNullable:!1},{type:"str",name:"data_json",isNullable:!1},{type:"raw",name:"data_raw",isNullable:!1}]},cncl_req:{name:"cncl_req",structName:"glue_msg_cancel_req",className:"GlueMsgCancelReq",fields:[{type:"int",name:"req_id",isNullable:!1}]},cncl_res:{name:"cncl_res",structName:"glue_msg_cancel_res",className:"GlueMsgCancelRes",fields:[{type:"bool",name:"success",isNullable:!1}]},slsv_req:{name:"slsv_req",structName:"glue_msg_slot_save_req",className:"GlueMsgSlotSaveReq",fields:[{type:"int",name:"id_slot",isNullable:!1}]},slsv_res:{name:"slsv_res",structName:"glue_msg_slot_save_res",className:"GlueMsgSlotSaveRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"n_tokens",isNullable:!1},{type:"raw",name:"data",isNullable:!1}]},slrs_req:{name:"slrs_req",structName:"glue_msg_slot_restore_req",className:"GlueMsgSlotRestoreReq",fields:[{type:"int",name:"id_slot",isNullable:!1},{type:"raw",name:"data",isNullable:!1}]},slrs_res:{name:"slrs_res",structName:"glue_msg_slot_restore_res",className:"GlueMsgSlotRestoreRes",fields:[{type:"bool",name:"success",isNullable:!1},{type:"str",name:"message",isNullable:!1},{type:"int",name:"n_tokens",isNullable:!1}]},tokn_req:{name:"tokn_req",structName:"glue_msg_tokenize_req",className:"GlueMsgTokenizeReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},tokn_res:{name:"tokn_res",structName:"glue_msg_tokenize_res",className:"GlueMsgTokenizeRes",fields:[{type:"str",name:"data_json",isNullable:!1}]},dtkn_req:{name:"dtkn_req",structName:"glue_msg_detokenize_req",className:"GlueMsgDetokenizeReq",fields:[{type:"str",name:"data_json",isNullable:!1}]},dtkn_res:{name:"dtkn_res",structName:"glue_msg_detokenize_res",className:"GlueMsgDetokenizeRes",fields:[{type:"str",name:"data_json",isNullable:!1}]},tbop_req:{name:"tbop_req",structName:"glue_msg_test_backend_ops_req",className:"GlueMsgTestBackendOpsReq",fields:[{type:"arr_str",name:"args",isNullable:!1}]},tbop_res:{name:"tbop_res",structName:"glue_msg_test_backend_ops_res",className:"GlueMsgTestBackendOpsRes",fields:[{type:"int",name:"retcode",isNullable:!1},{type:"bool",name:"success",isNullable:!1}]}},Z=new Uint8Array([71,76,85,69]),Se=0,Yt=1,Vt=2,Kt=3,Qt=4,Xt=5,Zt=6,en=7,tn=8,nn=9,rn=10,lt={str:Qt,int:Vt,float:Kt,bool:Yt,raw:Xt,arr_str:nn,arr_int:en,arr_float:tn,arr_bool:Zt,arr_raw:rn,null:Se};function sn(t){let e=0,r=new DataView(t.buffer),n=()=>{let g=r.getUint32(e,!0);return e+=4,g},s=()=>{let g=r.getInt32(e,!0);return e+=4,g},a=()=>{let g=r.getFloat32(e,!0);return e+=4,g},l=()=>n()!==0,o=g=>{let b=g??n(),R=new TextDecoder().decode(t.slice(e,e+b));return e+=b,R},c=()=>{let g=n(),b=t.slice(e,e+g);return e+=g,b},i=g=>{let b=n(),R=new Array(b);for(let I=0;I<b;I++)R[I]=g();return R},h=()=>null,w=g=>{switch(g.type){case"str":return o();case"int":return s();case"float":return a();case"bool":return l();case"raw":return c();case"arr_str":return i(o);case"arr_int":return i(s);case"arr_float":return i(a);case"arr_bool":return i(l);case"arr_raw":return i(c);case"null":return h()}},y=t[0]===Z[0]&&t[1]===Z[1]&&t[2]===Z[2]&&t[3]===Z[3];if(e+=4,!y)throw new Error("Invalid magic number");if(n()!==st)throw new Error("Invalid version number");let u=o(8),m=at[u];if(!m)throw new Error(`Unknown message name: ${u}`);let v={_name:u};for(let g of m.fields){let b=n();if(b===Se){if(!g.isNullable)throw new Error(`${u}: Expect field ${g.name} to be non-nullable`);v[g.name]=null;continue}if(b!==lt[g.type])throw new Error(`${u}: Expect field ${g.name} to have type ${g.type}`);v[g.name]=w(g)}return v}function an(t){let e=at[t._name];if(!e)throw new Error(`Unknown message name: ${t._name}`);let r=[],n=u=>{let m=new ArrayBuffer(4);new DataView(m).setUint32(0,u,!0),r.push(new Uint8Array(m))},s=u=>{let m=new ArrayBuffer(4);new DataView(m).setInt32(0,u,!0),r.push(new Uint8Array(m))},a=u=>{let m=new ArrayBuffer(4);new DataView(m).setFloat32(0,u,!0),r.push(new Uint8Array(m))},l=u=>{n(u?1:0)},o=u=>{let m=new TextEncoder().encode(u);n(m.byteLength),r.push(m)},c=u=>{n(u.byteLength),r.push(u)},i=(u,m)=>{n(u.length);for(let v of u)m(v)},h=()=>{};r.push(Z),n(st);{let u=new TextEncoder().encode(t._name);r.push(u)}for(let u of e.fields){let m=t[u.name];if(!u.isNullable&&m==null)throw new Error(`${t._name}: Expect field ${u.name} to be non-nullable`);if(m==null){n(Se);continue}switch(n(lt[u.type]),u.type){case"str":o(m);break;case"int":s(m);break;case"float":a(m);break;case"bool":l(m);break;case"raw":c(m);break;case"arr_str":i(m,o);break;case"arr_int":i(m,s);break;case"arr_float":i(m,a);break;case"arr_bool":i(m,l);break;case"arr_raw":i(m,c);break;case"null":h();break}}let w=r.reduce((u,m)=>u+m.byteLength,0),y=new Uint8Array(w),p=0;for(let u of r)y.set(u,p),p+=u.byteLength;return y}var Yn=new TextDecoder,xe=/-(\d{5})-of-(\d{5})\.gguf(?:\?.*)?$/,Ce=t=>{let e=t.match(xe);return e?{baseURL:t.replace(xe,""),current:parseInt(e[1]),total:parseInt(e[2])}:{baseURL:t,current:1,total:1}},ln=t=>{t.every(r=>!!r.name)&&t.length>1&&t.sort((n,s)=>{let a=Ce(n.name),l=Ce(s.name);return a.current-l.current})},on=t=>new Promise(e=>setTimeout(e,t)),Pe=t=>typeof document>"u"?new URL(t,self.location.href).href:new URL(t,document.baseURI).href,Fe=(t,e)=>Array(Math.max(e-String(t).length+1,0)).join("0")+t,ue=t=>t.reduce((e,r)=>e+r,0),ie=t=>!!t?.startsWith,ot="mmproj.gguf",it="draft.gguf",Te=t=>d(void 0,null,function*(){let e;try{e=yield Bt(t)}catch{return{role:"model"}}if(e.arch==="clip")return{role:"mmproj"};if(e.type==="adapter")return{role:"lora"};if(e.arch==="dflash")return{role:"draft",spec_type:"draft-dflash"};if(e.arch==="eagle3")return{role:"draft",spec_type:"draft-eagle3"};if(e.splitCount<=1){let r=new Set,n=new Set;for(let s of e.tensorNames){let a=s.match(/^blk\.(\d+)\.(nextn\.)?/);a&&(r.add(a[1]),a[2]&&n.add(a[1]))}if(n.size>0&&[...r].every(s=>n.has(s)))return{role:"draft",spec_type:"draft-mtp"}}return{role:"model"}}),cn=(t,e,...r)=>d(void 0,[t,e,...r],function*(n,s,a=[]){let l=[],o=null,c=null,i=[...a],h=(v,g)=>{if(c)throw new Error("More than one speculative draft model is given");c={blob:v,spec_type:g}};if(s){let v=yield Te(s);h(s,v.role==="draft"?v.spec_type:"draft-simple")}for(let v of n){let g=yield Te(v);if(g.role==="mmproj"){if(o)throw new Error("More than one mmproj file is given");o=v}else g.role==="lora"?i.push(v):g.role==="draft"?h(v,g.spec_type):l.push(v)}if(l.length===0)throw new Error("No model file is given");l.length===1&&l.splice(0,1,...yield Jt(l[0])),ln(l);let w=l.map((v,g)=>({blob:v,name:`model-${Fe(g+1,5)}-of-${Fe(l.length,5)}.gguf`})),y=o?{blob:o,name:ot}:null,p=c,u=p?{blob:p.blob,name:it,spec_type:p.spec_type}:null,m=i.map((v,g)=>({blob:v,name:`lora-${g+1}.gguf`}));return{llm:w,mmproj:y,draft:u,loras:m,all:[...w,...y?[y]:[],...u?[{blob:u.blob,name:u.name}]:[],...m]}}),Ie=()=>(t=>d(void 0,null,function*(){try{return typeof MessageChannel<"u"&&new MessageChannel().port1.postMessage(new SharedArrayBuffer(1)),WebAssembly.validate(t)}catch{return!1}}))(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,5,4,1,3,1,1,10,11,1,9,0,65,0,254,16,2,0,26,11])),dn=()=>d(void 0,null,function*(){return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,4,1,96,0,0,3,2,1,0,10,8,1,6,0,6,64,25,11,11]))}),un=()=>d(void 0,null,function*(){return WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,10,1,8,0,65,0,253,15,253,98,11]))}),le=()=>!!WebAssembly.Suspending,Ue=()=>!!navigator.gpu,ct=()=>WebAssembly.validate(new Uint8Array([0,97,115,109,1,0,0,0,1,5,1,96,0,1,123,3,2,1,0,10,15,1,13,0,65,0,253,15,65,0,253,15,253,128,2,11])),hn=()=>d(void 0,null,function*(){if(!(yield dn()))throw new Error("WebAssembly runtime does not support exception handling");if(!(yield un()))throw new Error("WebAssembly runtime does not support SIMD")}),he=()=>!!navigator.userAgent.match(/Firefox\/([0-9\.]+)(?:\s|$)/),fn=/^.*\.gguf(?:\?.*)?$/,dt=t=>fn.test(t),ut=()=>!!navigator.userAgent.match(/Version\/([0-9\._]+).*Mobile.*Safari.*/),ht=t=>{let e=URL.createObjectURL(ie(t)?new Blob([t],{type:"text/javascript"}):t);return new Worker(e)},mn=t=>(...e)=>{let r=[],n,s;return r.push(new Promise((a,l)=>{n=a,s=l})),t(...e,(a,l,o)=>{if(o){s(o);return}n([a,l]),r.push(new Promise((c,i)=>{n=c,s=i}))}),(function(){return Ae(this,null,function*(){let a;for(let l=0,o=!1;!o;l++)[a,o]=yield new J(r[l]),delete r[l],a!==void 0&&(yield a)})})()},re=t=>le()||t,pn=()=>!le()||!ct(),Le=16,De={autoMinSize:2.5*1024*1024*1024,mainMemMax:3584},fe="b12637-0b51bb2",_n=`// Start the main llama.cpp
let wllamaMalloc;
let wllamaStart;
let wllamaAction;
let wllamaExit;
let wllamaDebug;
let wllamaRpcServe;

let Module = null;
let lastStack = '';
let isAborted = false;
let hasMultithread = false;

//////////////////////////////////////////////////////////////
// UTILS
//////////////////////////////////////////////////////////////

// send message back to main thread
const msg = (data, transfer) => postMessage(data, transfer);

// Convert CPP log into JS log
const cppLogToJSLog = (line) => {
  const matched = line.match(/@@(DEBUG|INFO|WARN|ERROR)@@(.*)/);
  return !!matched
    ? {
        level: (matched[1] === 'INFO' ? 'debug' : matched[1]).toLowerCase(),
        text: matched[2],
      }
    : { level: 'log', text: line };
};

const getHeapU8 = () => {
  const buffer = Module.wasmMemory.buffer;
  return new Uint8Array(buffer);
};

// Get module config that forwards stdout/err to main thread
const getWModuleConfig = (_argMainScriptBlob, wasmModule) => {
  var pathConfig = RUN_OPTIONS.pathConfig;
  var pthreadPoolSize = RUN_OPTIONS.nbThread;
  var argMainScriptBlob = _argMainScriptBlob;

  hasMultithread = pthreadPoolSize > 1;

  msg({
    verb: 'console.debug',
    args: [
      \`Multithread enabled: \${hasMultithread}, pthreadPoolSize: \${pthreadPoolSize}\`,
    ],
  });

  if (!pathConfig['wllama.wasm']) {
    throw new Error('"wllama.wasm" is missing in pathConfig');
  }
  return {
    noInitialRun: true,
    // wasm is compiled by main thread; onSuccess needs the module to share it with pthreads
    instantiateWasm: function (imports, onSuccess) {
      WebAssembly.instantiate(wasmModule, imports)
        .then((instance) => onSuccess(instance, wasmModule))
        .catch(handleError);
      return {};
    },
    print: function (text) {
      if (arguments.length > 1)
        text = Array.prototype.slice.call(arguments).join(' ');
      msg({ verb: 'console.log', args: [text] });
    },
    printErr: function (text) {
      if (arguments.length > 1)
        text = Array.prototype.slice.call(arguments).join(' ');
      if (text.startsWith('@@STACK@@')) {
        lastStack = text.slice('@@STACK@@'.length);
        return;
      }
      const logLine = cppLogToJSLog(text);
      msg({ verb: 'console.' + logLine.level, args: [logLine.text] });
    },
    locateFile: function (filename, basePath) {
      const p = pathConfig[filename];
      const truncate = (str) =>
        str.length > 128 ? \`\${str.substr(0, 128)}...\` : str;
      if (filename.match(/wllama\\.worker\\.js/)) {
        msg({
          verb: 'console.error',
          args: [
            '"wllama.worker.js" is removed from v2.2.1. Hint: make sure to clear browser\\'s cache.',
          ],
        });
      } else {
        msg({
          verb: 'console.debug',
          args: [\`Loading "\${filename}" from "\${truncate(p)}"\`],
        });
        return p;
      }
    },
    mainScriptUrlOrBlob: hasMultithread
      ? argMainScriptBlob
      : 'throw new Error("Multithreading is not enabled")',
    pthreadPoolSize: hasMultithread ? pthreadPoolSize : 0,
    wasmMemory: hasMultithread ? getWasmMemory() : null,
    onAbort: function (reason) {
      isAborted = true;
      rpcFailAll();
      // the reason can be an Error (for example a failed wasm instantiate)
      const message = reason?.message ?? String(reason);
      msg({ verb: 'signal.abort', args: ['abort', message, lastStack, null] });
    },
    onExit: function (code) {
      isAborted = true;
      const callstack = new Error().stack.toString();
      msg({
        verb: 'signal.abort',
        args: ['abort', 'exit(' + code + ')', callstack, null],
      });
    },
  };
};

// Get the memory to be used by wasm. (Only used in multi-thread mode)
// Because we have a weird OOM issue on iOS, we need to try some values
// See: https://github.com/emscripten-core/emscripten/issues/19144
//      https://github.com/godotengine/godot/issues/70621
const getWasmMemory = () => {
  let minBytes = 128 * 1024 * 1024;
  let maxBytes = 4096 * 1024 * 1024;
  let stepBytes = 128 * 1024 * 1024;
  while (maxBytes > minBytes) {
    try {
      const wasmMemory = new WebAssembly.Memory({
        initial: minBytes / 65536,
        maximum: maxBytes / 65536,
        shared: true,
      });
      return wasmMemory;
    } catch (e) {
      maxBytes -= stepBytes;
      continue; // retry
    }
  }
  throw new Error('Cannot allocate WebAssembly.Memory');
};

//////////////////////////////////////////////////////////////
// HEAPFS PATCH
//////////////////////////////////////////////////////////////

/**
 * By default, emscripten uses memfs. The way it works is by
 * allocating new Uint8Array in javascript heap. This is not good
 * because it requires files to be copied to wasm heap each time
 * a file is read.
 *
 * HeapFS is an alternative, which resolves this problem by
 * allocating space for file directly inside wasm heap. This
 * allows us to mmap without doing any copy.
 *
 * For llama.cpp, this is great because we use MAP_SHARED
 *
 * Ref: https://github.com/ngxson/wllama/pull/39
 * Ref: https://github.com/emscripten-core/emscripten/blob/main/src/library_memfs.js
 */

const fsNameToFile = {}; // map Name => File
const fsIdToFile = {}; // map ID => File
let currFileId = 0;

// Patch and redirect memfs calls to wllama
const patchHeapFS = () => {
  const m = Module;
  // save functions
  m.MEMFS.stream_ops._read = m.MEMFS.stream_ops.read;
  m.MEMFS.stream_ops._write = m.MEMFS.stream_ops.write;
  m.MEMFS.stream_ops._llseek = m.MEMFS.stream_ops.llseek;
  m.MEMFS.stream_ops._allocate = m.MEMFS.stream_ops.allocate;
  m.MEMFS.stream_ops._mmap = m.MEMFS.stream_ops.mmap;
  m.MEMFS.stream_ops._msync = m.MEMFS.stream_ops.msync;

  const patchStream = (stream) => {
    const name = stream.node.name;
    if (fsNameToFile[name]) {
      const f = fsNameToFile[name];
      const ptr = Number(f.ptr);
      stream.node.contents = getHeapU8().subarray(ptr, ptr + f.size);
      stream.node.usedBytes = f.size;
    }
  };

  // replace "read" functions
  m.MEMFS.stream_ops.read = function (
    stream,
    buffer,
    offset,
    length,
    position
  ) {
    patchStream(stream);
    return m.MEMFS.stream_ops._read(stream, buffer, offset, length, position);
  };
  m.MEMFS.ops_table.file.stream.read = m.MEMFS.stream_ops.read;

  // replace "llseek" functions
  m.MEMFS.stream_ops.llseek = function (stream, offset, whence) {
    patchStream(stream);
    return m.MEMFS.stream_ops._llseek(stream, offset, whence);
  };
  m.MEMFS.ops_table.file.stream.llseek = m.MEMFS.stream_ops.llseek;

  // replace "mmap" functions
  m.MEMFS.stream_ops.mmap = function (stream, length, position, prot, flags) {
    patchStream(stream);
    const name = stream.node.name;
    if (fsNameToFile[name]) {
      const f = fsNameToFile[name];
      const mmapPtr = f.ptr + position;
      return {
        ptr: mmapPtr,
        allocated: false,
      };
    } else {
      return m.MEMFS.stream_ops._mmap(stream, length, position, prot, flags);
    }
  };
  m.MEMFS.ops_table.file.stream.mmap = m.MEMFS.stream_ops.mmap;

  // mount FS
  m.FS.mkdir('/models');
  m.FS.mount(m.MEMFS, { root: '.' }, '/models');
};

// Allocate a new file in wllama heapfs, returns file ID
const heapfsAlloc = (name, size, allocBuffer) => {
  if (size < 1) {
    throw new Error('File size must be bigger than 0');
  }
  const m = Module;
  // >>> 0: a wasm32 pointer above 2GB arrives as a negative number
  const ptr = allocBuffer ? m.mmapAlloc(size) >>> 0 : 0;
  const file = {
    ptr: ptr,
    size: size,
    id: currFileId++,
  };
  fsIdToFile[file.id] = file;
  fsNameToFile[name] = file;
  return file.id;
};

// Add new file to wllama heapfs, return number of written bytes
const heapfsWrite = (id, buffer, offset) => {
  if (fsIdToFile[id]) {
    const { ptr, size } = fsIdToFile[id];
    const afterWriteByte = offset + buffer.byteLength;
    if (afterWriteByte > size) {
      throw new Error(
        \`File ID \${id} write out of bound, afterWriteByte = \${afterWriteByte} while size = \${size}\`
      );
    }
    getHeapU8().set(buffer, Number(ptr) + offset);
    return buffer.byteLength;
  } else {
    throw new Error(\`File ID \${id} not found in heapfs\`);
  }
};

//////////////////////////////////////////////////////////////
// ASYNC FILE READ
//////////////////////////////////////////////////////////////

let isAwaitReading = false;
let pendingReadPromise = null;
let pendingReadResolve = null;
let pendingReadReject = null;

const _stripModelsPrefix = (path) => path.replace(/^\\/?models\\//, '');

// reads are split in chunks of READ_CHUNK at most (postMessage cannot send an ArrayBuffer bigger than 2GB).
// Each chunk is a new ArrayBuffer, garbage once copied to the heap: small chunks keep that garbage small while loading.
// llama.cpp uploads the weights to the GPU and to rpc workers in reads of 1MB, one round trip to the main thread each,
// so sequential reads get a read-ahead that grows (8 times the read, then 4 times more each time) up to READ_CHUNK; other reads (small tensors, the loader jumps between them) get only what they ask for
const READ_CHUNK = 32 * 1024 * 1024;
let readAhead = null; // { name, offset, bytes }: the rest of the last chunk
let seqName = null; // the next sequential read is name at seqNext
let seqNext = -1;
let seqWindow = 0;

// Files of the OPFS cache are read with a sync access handle, straight into the heap: no Blob, no round trip to the main thread
// (12-25x faster on Android). It is opened when needed and closed after each wasm call, so the cache can change the file in between
const opfsFiles = {}; // name -> { path (in OPFS), size, access, failed }

// returns the number of bytes read, or -1 to read the Blob instead
const opfsRead = async (name, offset, req_size, out_ptr) => {
  const f = opfsFiles[name];
  if (!f || f.failed) return -1;
  try {
    if (!f.access) {
      let dir = await navigator.storage.getDirectory();
      for (const d of f.path.slice(0, -1))
        dir = await dir.getDirectoryHandle(d);
      const handle = await dir.getFileHandle(f.path[f.path.length - 1]);
      f.access = await handle.createSyncAccessHandle({ mode: 'read-only' });
      if (f.access.getSize() !== f.size) {
        throw new Error('the file in the cache changed');
      }
      if (!f.used) {
        f.used = true;
        msg({
          verb: 'console.debug',
          args: [\`Reading \${name} with an OPFS sync access handle\`],
        });
      }
    }
    return f.access.read(getHeapU8().subarray(out_ptr, out_ptr + req_size), {
      at: offset,
    });
  } catch (err) {
    // for example: another tab has the file open, or the browser does not have sync access handles
    f.failed = true;
    msg({
      verb: 'console.warn',
      args: [
        \`Cannot read \${name} with an OPFS sync access handle, reading the Blob instead: \${err}\`,
      ],
    });
    return -1;
  }
};

const opfsCloseAll = () => {
  for (const f of Object.values(opfsFiles)) {
    if (f.access) {
      try {
        f.access.close();
      } catch {}
      f.access = null;
    }
  }
};

// Called from EM_ASYNC_JS stub in cpp/wllama-patch.cpp (path is already a JS string)
const _wllama_js_file_read = async (path, offset, req_size, out_ptr) => {
  const name = _stripModelsPrefix(path);
  const n = await opfsRead(name, offset, req_size, out_ptr);
  if (n >= 0) return n;
  let total = 0;
  while (total < req_size) {
    const pos = offset + total;
    const left = req_size - total;
    const ra = readAhead;
    if (
      ra &&
      ra.name === name &&
      pos >= ra.offset &&
      pos < ra.offset + ra.bytes.length
    ) {
      const start = pos - ra.offset;
      const n = Math.min(left, ra.bytes.length - start);
      getHeapU8().set(ra.bytes.subarray(start, start + n), out_ptr + total);
      total += n;
      seqName = name;
      seqNext = pos + n;
      continue;
    }
    const sequential = name === seqName && pos === seqNext;
    seqWindow = sequential ? Math.max(seqWindow * 4, left * 8) : 0;
    const size = Math.min(READ_CHUNK, Math.max(left, seqWindow));
    const bytes = await readFileBytes(name, pos, size);
    const n = Math.min(left, bytes.length);
    getHeapU8().set(bytes.subarray(0, n), out_ptr + total);
    total += n;
    readAhead = bytes.length > n ? { name, offset: pos, bytes } : null;
    seqName = name;
    seqNext = pos + n;
    if (n < left && bytes.length < size) break; // end of file
  }
  return total;
};

const readFileBytes = async (name, offset, req_size) => {
  pendingReadPromise = new Promise((res, rej) => {
    pendingReadResolve = res;
    pendingReadReject = rej;
  });
  isAwaitReading = true;

  postMessage({ verb: 'fs.read_req', args: [name, offset, req_size] });

  let data;
  try {
    data = await pendingReadPromise;
  } finally {
    isAwaitReading = false;
    pendingReadPromise = null; // do not keep the read buffer alive
    pendingReadResolve = null;
    pendingReadReject = null;
  }
  return new Uint8Array(data);
};

//////////////////////////////////////////////////////////////
// MAIN CODE
//////////////////////////////////////////////////////////////

const callWrapper = (name, ret, args, isAsync) => {
  const fn = Module.cwrap(
    name,
    ret,
    args,
    isAsync ? { async: true } : undefined
  );
  return async (action, req) => {
    // console.log(\`Calling \${name} with action:\`, action, 'and req:', req);
    let result;
    try {
      if (args.length === 2) {
        result = isAsync ? await fn(action, req) : fn(action, req);
      } else {
        result = fn();
      }
    } catch (ex) {
      console.error(ex);
      throw ex;
    }
    return result;
  };
};

// re-entering the wasm while a call is suspended (JSPI / asyncify) corrupts its state, so only one call runs at a time and the rest wait in the queue
let wasmCallBusy = false;
const wasmCallQueue = [];

const runWasmCall = async (callbackId, fn) => {
  if (isAborted) {
    // the wasm is dead, fail fast instead of calling into it
    msg({ callbackId, err: 'wllama has crashed, please reload the module' });
    return;
  }
  if (wasmCallBusy) {
    wasmCallQueue.push({ callbackId, fn });
    return;
  }
  wasmCallBusy = true;
  try {
    await fn();
  } finally {
    opfsCloseAll();
    wasmCallBusy = false;
    if (isAborted) {
      // do not touch the wasm again after it aborted; the main thread already rejected the queued tasks
      wasmCallQueue.length = 0;
    } else {
      const next = wasmCallQueue.shift();
      if (next) runWasmCall(next.callbackId, next.fn);
    }
  }
};

const runAction = async (data) => {
  const { args, callbackId } = data;
  const argAction = args[0];
  const argEncodedMsg = args[1];
  try {
    // >>> 0: a wasm32 pointer above 2GB arrives as a negative number
    const inputPtr = (await wllamaMalloc(argEncodedMsg.byteLength, 0)) >>> 0;
    // copy data to wasm heap
    const inputBuffer = new Uint8Array(
      getHeapU8().buffer,
      Number(inputPtr),
      argEncodedMsg.byteLength
    );
    inputBuffer.set(argEncodedMsg, 0);
    const outputPtr = (await wllamaAction(argAction, inputPtr)) >>> 0;
    if (!Number(outputPtr)) {
      msg({
        callbackId,
        err: \`Action "\${argAction}" failed, see the native log\`,
      });
      return;
    }
    // length of output buffer is written at the first 4 bytes of input buffer
    const outputLen = new Uint32Array(
      getHeapU8().buffer,
      Number(inputPtr),
      1
    )[0];
    // copy the output buffer to JS heap
    const outputBuffer = new Uint8Array(outputLen);
    const outputSrcView = new Uint8Array(
      getHeapU8().buffer,
      Number(outputPtr),
      outputLen
    );
    outputBuffer.set(outputSrcView, 0); // copy it
    msg({ callbackId, result: outputBuffer }, [outputBuffer.buffer]);
  } catch (err) {
    handleError(err);
  }
};

function handleError(err) {
  // If WASM already aborted, onAbort already sent signal.abort; skip to avoid
  // re-reporting the resulting WebAssembly.RuntimeError as a JS exception.
  if (isAborted) return;

  const message = err ? err.message || String(err) : 'Unknown error';
  const stack = err ? err.stack || String(err) : '';
  msg({
    verb: 'signal.abort',
    args: ['exception', message, stack, err],
  });
}

onmessage = async (e) => {
  if (!e.data) return;
  const { verb, args, callbackId } = e.data;

  // fs.read_res arrives while wasm is JSPI-suspended; resolve the pending promise.
  if (verb === 'fs.read_res') {
    if (pendingReadResolve) {
      pendingReadResolve(args[0]);
    }
    return;
  }

  // Guard: while awaiting a file read, reject any other incoming task.
  if (isAwaitReading) {
    if (callbackId) {
      msg({
        callbackId,
        err: 'Worker is suspended waiting for file data (JSPI)',
      });
    }
    return;
  }

  if (!callbackId) {
    msg({ verb: 'console.error', args: ['callbackId is required', e.data] });
    return;
  }

  if (verb === 'module.init') {
    const argMainScriptBlob = args[0];
    const argUseAsyncFile = args[1];
    const argWasmModule = args[2];
    const argRpc = args[3]; // { env, channels } of the rpc workers
    try {
      Module = getWModuleConfig(argMainScriptBlob, argWasmModule);
      if (argRpc) {
        rpcSetChannels(argRpc.channels);
        // ggml-rpc does its I/O in a thread per server: send the channels to the pthread workers, and add one thread per server (the exception to the pool size rule, see README-dev.md)
        const BaseWorker = self.Worker;
        self.Worker = class extends BaseWorker {
          constructor(...a) {
            super(...a);
            this.postMessage({ cmd: 'wllamaRpc', channels: argRpc.channels });
          }
        };
        if (Module.pthreadPoolSize) {
          Module.pthreadPoolSize += argRpc.channels.length;
        }
      }
      Module.preRun = () => {
        if (argUseAsyncFile) {
          Module.ENV['USE_ASYNC_FILE'] = '1';
        }
        Object.assign(Module.ENV, argRpc?.env ?? {});
      };
      Module.onRuntimeInitialized = () => {
        // async call once module is ready
        // init FS
        patchHeapFS();
        // init cwrap
        const pointer = 'number';
        // TODO: note sure why emscripten cannot bind if there is only 1 argument
        wllamaMalloc = callWrapper('wllama_malloc', pointer, [
          'number',
          pointer,
        ]);
        wllamaStart = callWrapper('wllama_start', 'string', [], true);
        wllamaAction = callWrapper(
          'wllama_action',
          pointer,
          ['string', pointer],
          true
        );
        wllamaExit = callWrapper('wllama_exit', 'string', []);
        wllamaDebug = callWrapper('wllama_debug', 'string', []);
        wllamaRpcServe = Module.cwrap(
          'wllama_rpc_serve',
          null,
          ['number', 'number'],
          { async: true }
        );
        msg({ callbackId, result: null });
      };
      wModuleInit();
    } catch (err) {
      handleError(err);
    }
    return;
  }

  if (verb === 'fs.alloc') {
    const argFilename = args[0];
    const argSize = args[1];
    const argAllocBuffer = args[2];
    if (args[3]) {
      opfsFiles[argFilename] = {
        path: args[3],
        size: argSize,
        access: null,
        failed: false,
      };
    }
    try {
      // create blank file
      const emptyBuffer = new ArrayBuffer(0);
      Module['FS_createDataFile'](
        '/models',
        argFilename,
        emptyBuffer,
        true,
        true,
        true
      );
      // alloc data on heap
      const fileId = heapfsAlloc(argFilename, argSize, argAllocBuffer);
      msg({ callbackId, result: { fileId } });
    } catch (err) {
      handleError(err);
    }
    return;
  }

  if (verb === 'fs.write') {
    const argFileId = args[0];
    const argBuffer = args[1];
    const argOffset = args[2];
    try {
      const writtenBytes = heapfsWrite(argFileId, argBuffer, argOffset);
      msg({ callbackId, result: { writtenBytes } });
    } catch (err) {
      handleError(err);
    }
    return;
  }

  // rpc worker: serve the CPU backend to the main wasm, this call never returns
  if (verb === 'rpc.serve') {
    const [port, nThreads] = args;
    msg({ callbackId, result: null });
    wllamaRpcServe(port, nThreads).catch((err) => {
      rpcFailAll();
      handleError(err);
    });
    return;
  }

  if (verb === 'wllama.start') {
    await runWasmCall(callbackId, async () => {
      try {
        const result = await wllamaStart();
        msg({ callbackId, result });
      } catch (err) {
        handleError(err);
      }
    });
    return;
  }

  if (verb === 'wllama.action') {
    await runWasmCall(callbackId, () => runAction(e.data));
    return;
  }

  if (verb === 'wllama.exit') {
    await runWasmCall(callbackId, async () => {
      try {
        const result = await wllamaExit();
        msg({ callbackId, result });
      } catch (err) {
        handleError(err);
      }
    });
    return;
  }

  if (verb === 'wllama.debug') {
    await runWasmCall(callbackId, async () => {
      try {
        const result = await wllamaDebug();
        msg({ callbackId, result });
      } catch (err) {
        handleError(err);
      }
    });
    return;
  }
};
`,gn=`let accessHandle;
let fileHandler;
let writePos = 0;
let abortController = new AbortController();

// keep the first \`offset\` bytes, the next writes go after them
async function openFile(filename, offset = 0) {
  const opfsRoot = await navigator.storage.getDirectory();
  const cacheDir = await opfsRoot.getDirectoryHandle('cache', { create: true });
  fileHandler = await cacheDir.getFileHandle(filename, { create: true });
  accessHandle = await fileHandler.createSyncAccessHandle();
  accessHandle.truncate(offset);
  writePos = offset;
}

async function writeFile(buf) {
  await writeFileAt(buf, writePos);
  writePos += buf.byteLength;
}

async function writeFileAt(buf, pos) {
  let n;
  try {
    n = accessHandle.write(buf, { at: pos });
  } catch (e) {
    // iOS Safari can close the handle in the middle of a download, open a new one and try once more
    if (e?.name !== 'InvalidStateError') throw e;
    accessHandle = await fileHandler.createSyncAccessHandle();
    n = accessHandle.write(buf, { at: pos });
  }
  // Chrome stops a file at 2000MB in an incognito window, the write returns a wrong count instead of throwing
  if (n !== buf.byteLength) {
    throw new DOMException(
      \`Cannot write past \${pos} bytes, the storage is full\`,
      'QuotaExceededError'
    );
  }
}

async function closeFile() {
  accessHandle.flush();
  accessHandle.close();
}

async function writeTextFile(filename, str) {
  await openFile(filename);
  await writeFile(new TextEncoder().encode(str));
  await closeFile();
}

const throttled = (func, delay) => {
  let lastRun = 0;
  return (...args) => {
    const now = Date.now();
    if (now - lastRun > delay) {
      lastRun = now;
      func.apply(null, args);
    }
  };
};

const assertNonNull = (val) => {
  if (val === null || val === undefined) {
    throw new Error('OPFS Worker: Assertion failed');
  }
};

// respond to main thread
const resOK = () => postMessage({ ok: true });
const resProgress = (loaded, total) =>
  postMessage({ progress: { loaded, total } });
const resErr = (err) => postMessage({ err });

onmessage = async (e) => {
  try {
    if (!e.data) return;

    /**
     * @param {Object} e.data
     *
     * Fine-control FS actions:
     * - { action: 'open', filename: 'string', offset: number }
     * - { action: 'write', buf: ArrayBuffer }
     * - { action: 'close' }
     *
     * Simple write API:
     * - { action: 'write-simple', filename: 'string', buf: ArrayBuffer }
     *
     * Download API:
     * - { action: 'download', url: 'string', filename: 'string', options: Object, metadataFileName: 'string' }
     * - { action: 'download-abort' }
     */
    const {
      action,
      filename,
      buf,
      url,
      options,
      metadataFileName,
      metadataAdditional,
    } = e.data;

    if (action === 'open') {
      assertNonNull(filename);
      await openFile(filename, e.data.offset ?? 0);
      return resOK();
    } else if (action === 'write') {
      assertNonNull(buf);
      await writeFile(buf);
      return resOK();
    } else if (action === 'write-at') {
      assertNonNull(buf);
      await writeFileAt(buf, e.data.pos);
      return resOK();
    } else if (action === 'close') {
      await closeFile();
      return resOK();
    } else if (action === 'write-simple') {
      assertNonNull(filename);
      assertNonNull(buf);
      await openFile(filename);
      await writeFile(buf);
      await closeFile();
      return resOK();
    } else if (action === 'download') {
      assertNonNull(url);
      assertNonNull(filename);
      assertNonNull(metadataFileName);
      assertNonNull(options);
      assertNonNull(options.aborted);
      abortController = new AbortController();
      if (options.aborted) abortController.abort();
      const response = await fetch(url, {
        ...options,
        signal: abortController.signal,
      });
      const contentLength = response.headers.get('content-length');
      const etag = (response.headers.get('etag') || '').replace(
        /[^A-Za-z0-9]/g,
        ''
      );
      const total = parseInt(contentLength, 10);
      const reader = response.body.getReader();
      await openFile(filename);
      let loaded = 0;
      const throttledProgress = throttled(resProgress, 100);
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        loaded += value.byteLength;
        await writeFile(value);
        throttledProgress(loaded, total);
      }
      resProgress(total, total); // 100% done
      await closeFile();
      // make sure this is in-sync with CacheEntryMetadata
      await writeTextFile(
        metadataFileName,
        JSON.stringify({
          originalURL: url,
          originalSize: total,
          etag,
          ...metadataAdditional,
        })
      );
      return resOK();
    } else if (action === 'download-abort') {
      if (abortController) {
        abortController.abort();
      }
      return;
    }

    throw new Error('OPFS Worker: Invalid action', e.data);
  } catch (err) {
    return resErr(err);
  }
};
`,wn=`// Firefox resolves WebGPU promises (onSubmittedWorkDone, mapAsync) only on a 100 ms timer: https://bugzilla.mozilla.org/show_bug.cgi?id=1870699
// A read back of a WebGPU canvas makes Firefox poll the device at once, and the poll also resolves our pending promises.
// So after each wait starts, we draw a 1x1 WebGPU canvas into a 2D canvas. See "Patches" in README-dev.md
(() => {
  if (
    typeof GPUAdapter === 'undefined' ||
    !/Firefox\\//.test(navigator.userAgent)
  ) {
    return;
  }

  let device = null;
  let gpuCanvas = null;
  let gpuCtx = null;
  let ctx2d = null;

  const requestDevice = GPUAdapter.prototype.requestDevice;
  GPUAdapter.prototype.requestDevice = async function (...args) {
    device = await requestDevice.apply(this, args);
    return device;
  };

  const poll = () => {
    if (!device) {
      return;
    }
    try {
      if (!gpuCanvas) {
        gpuCanvas = new OffscreenCanvas(1, 1);
        gpuCtx = gpuCanvas.getContext('webgpu');
        gpuCtx.configure({
          device,
          format: navigator.gpu.getPreferredCanvasFormat(),
          alphaMode: 'opaque',
        });
        ctx2d = new OffscreenCanvas(1, 1).getContext('2d');
      }
      // without new work on the canvas, Firefox gives the last frame and does not poll
      const encoder = device.createCommandEncoder();
      encoder
        .beginRenderPass({
          colorAttachments: [
            {
              view: gpuCtx.getCurrentTexture().createView(),
              loadOp: 'clear',
              storeOp: 'store',
            },
          ],
        })
        .end();
      device.queue.submit([encoder.finish()]);
      ctx2d.drawImage(gpuCanvas, 0, 0);
    } catch (e) {
      // stop polling, the waits use the 100 ms timer again
      console.warn('wllama: WebGPU poll patch disabled:', e);
      device = null;
    }
  };

  const onSubmittedWorkDone = GPUQueue.prototype.onSubmittedWorkDone;
  GPUQueue.prototype.onSubmittedWorkDone = function (...args) {
    const promise = onSubmittedWorkDone.apply(this, args);
    poll();
    return promise;
  };

  const mapAsync = GPUBuffer.prototype.mapAsync;
  GPUBuffer.prototype.mapAsync = function (...args) {
    const promise = mapAsync.apply(this, args);
    poll();
    return promise;
  };
})();
`,qe=`// transport for ggml-rpc between wasm instances, see cpp/wllama-rpc-transport.cpp
// this code runs in the main worker and in the pthread workers: on the client, ggml-rpc does its I/O in its own thread

// a channel links the client wasm to one server wasm, see cpp/wllama-rpc-transport.cpp
// int32 header: connection id, closed connection id, head and tail of the client->server and server->client rings,
// accepted connection id, and a flag set when the server is gone
const RPC_CONN = 0;
const RPC_CLOSED = 1;
const RPC_RING_IDX = [2, 3, 4, 5];
const RPC_ACCEPTED = 6;
const RPC_FAILED = 7;
const RPC_HEADER_BYTES = 64;
const RPC_WAIT_MS = 100;
const rpcChannels = {}; // port -> channel

// main worker: Module.wasmMemory; pthread worker: the emscripten global wasmMemory
const rpcHeapU8 = () =>
  new Uint8Array(
    (typeof wasmMemory !== 'undefined' ? wasmMemory : Module.wasmMemory).buffer
  );

const rpcSetChannels = (channels) => {
  for (const { port, sab, role } of channels) {
    const cap = (sab.byteLength - RPC_HEADER_BYTES) / 2; // power of 2
    const c2s = {
      head: 2,
      tail: 3,
      data: new Uint8Array(sab, RPC_HEADER_BYTES, cap),
    };
    const s2c = {
      head: 4,
      tail: 5,
      data: new Uint8Array(sab, RPC_HEADER_BYTES + cap, cap),
    };
    rpcChannels[port] = {
      hdr: new Int32Array(sab, 0, RPC_HEADER_BYTES / 4),
      cap,
      tx: role === 'client' ? c2s : s2c,
      rx: role === 'client' ? s2c : c2s,
      served: 0,
    };
  }
};

const rpcIsOpen = (ch, conn) =>
  Atomics.load(ch.hdr, RPC_CONN) === conn &&
  Atomics.load(ch.hdr, RPC_CLOSED) !== conn &&
  Atomics.load(ch.hdr, RPC_FAILED) === 0;

const rpcWakeAll = (hdr) => {
  for (const i of [RPC_CONN, ...RPC_RING_IDX, RPC_ACCEPTED]) {
    Atomics.notify(hdr, i);
  }
};

const _wllama_rpc_has = (port) => (rpcChannels[port] ? 1 : 0);

// server: wait for the next connection from the client
// the previous connection is done here, so the rings are reset here and not by the client:
// otherwise the server could still read the new connection's data for the previous one
const _wllama_rpc_accept = (port) => {
  const ch = rpcChannels[port];
  if (!ch) return 0;
  while (true) {
    const conn = Atomics.load(ch.hdr, RPC_CONN);
    if (conn > ch.served) {
      ch.served = conn;
      for (const i of RPC_RING_IDX) Atomics.store(ch.hdr, i, 0);
      Atomics.store(ch.hdr, RPC_ACCEPTED, conn);
      Atomics.notify(ch.hdr, RPC_ACCEPTED);
      return conn;
    }
    Atomics.wait(ch.hdr, RPC_CONN, conn, RPC_WAIT_MS);
  }
};

// client: start a new connection, and wait for the server to accept it (it resets the rings)
const _wllama_rpc_connect = (port) => {
  const ch = rpcChannels[port];
  if (!ch) return 0;
  const conn = Atomics.add(ch.hdr, RPC_CONN, 1) + 1;
  // the server can be waiting for data of the previous connection
  rpcWakeAll(ch.hdr);
  while (true) {
    if (Atomics.load(ch.hdr, RPC_FAILED) !== 0) return 0;
    const accepted = Atomics.load(ch.hdr, RPC_ACCEPTED);
    // a newer connection was accepted: this one is already closed
    if (accepted >= conn) return accepted === conn ? conn : 0;
    Atomics.wait(ch.hdr, RPC_ACCEPTED, accepted, RPC_WAIT_MS);
  }
};

// head and tail count bytes and wrap at 2^31, (head - tail) | 0 is still the used size
const _wllama_rpc_send = (port, conn, ptr, size) => {
  const ch = rpcChannels[port];
  const { hdr, cap, tx } = ch;
  let done = 0;
  while (done < size) {
    if (!rpcIsOpen(ch, conn)) return 0;
    const head = Atomics.load(hdr, tx.head);
    const tail = Atomics.load(hdr, tx.tail);
    const free = cap - ((head - tail) | 0);
    if (free === 0) {
      Atomics.wait(hdr, tx.tail, tail, RPC_WAIT_MS);
      continue;
    }
    const pos = head & (cap - 1);
    const n = Math.min(free, size - done, cap - pos);
    tx.data.set(rpcHeapU8().subarray(ptr + done, ptr + done + n), pos);
    Atomics.store(hdr, tx.head, (head + n) | 0);
    Atomics.notify(hdr, tx.head);
    done += n;
  }
  return 1;
};

const _wllama_rpc_recv = (port, conn, ptr, size) => {
  const ch = rpcChannels[port];
  const { hdr, cap, rx } = ch;
  let done = 0;
  while (done < size) {
    const head = Atomics.load(hdr, rx.head);
    const tail = Atomics.load(hdr, rx.tail);
    const used = (head - tail) | 0;
    if (used === 0) {
      if (!rpcIsOpen(ch, conn)) return 0;
      Atomics.wait(hdr, rx.head, head, RPC_WAIT_MS);
      continue;
    }
    const pos = tail & (cap - 1);
    const n = Math.min(used, size - done, cap - pos);
    rpcHeapU8().set(rx.data.subarray(pos, pos + n), ptr + done);
    Atomics.store(hdr, rx.tail, (tail + n) | 0);
    Atomics.notify(hdr, rx.tail);
    done += n;
  }
  return 1;
};

const _wllama_rpc_close = (port, conn) => {
  const ch = rpcChannels[port];
  if (!ch) return;
  Atomics.store(ch.hdr, RPC_CLOSED, conn);
  rpcWakeAll(ch.hdr);
};

// server: the wasm failed, so the client fails its pending and next calls instead of waiting forever
const rpcFailAll = () => {
  for (const ch of Object.values(rpcChannels)) {
    Atomics.store(ch.hdr, RPC_FAILED, 1);
    rpcWakeAll(ch.hdr);
  }
};

// pthread workers get the channels as their first message, see the Worker wrapper in llama-cpp.js
self.addEventListener('message', (e) => {
  if (e.data?.cmd === 'wllamaRpc') {
    rpcSetChannels(e.data.channels);
    e.stopImmediatePropagation();
  }
});
`,ft=new WeakMap,yn=t=>ft.get(t),bn=class{isSupported(){var t;return typeof navigator<"u"&&"storage"in navigator&&!!((t=navigator.storage)!=null&&t.getDirectory)}read(t){return d(this,null,function*(){try{let n=yield(yield(yield ne()).getFileHandle(t)).getFile();return ft.set(n,[mt,t]),n}catch{return null}})}write(t,e,r,n=0){return d(this,null,function*(){let s=yield Oe(t,n),a=e.getReader();try{for(;;){let{done:l,value:o}=yield a.read();if(l)break;yield s.write(o)}}finally{yield s.close()}})}canWriteAt(){return!0}openWriter(t,e){return d(this,null,function*(){let r=yield Oe(t,e),n=Promise.resolve(),s=a=>n=n.then(a,a);return{write:(a,l)=>s(()=>r.writeAt(a,l)),close:()=>s(()=>r.close())}})}getSize(t){return d(this,null,function*(){try{return(yield(yield(yield ne()).getFileHandle(t)).getFile()).size}catch{return-1}})}list(){return d(this,null,function*(){let t=yield ne(),e=[];try{for(var r=Qe(t.entries()),n,s,a;n=!(s=yield r.next()).done;n=!1){let[l,o]=s.value;if(o.kind==="file"){let c=yield o.getFile();e.push({key:l,size:c.size})}}}catch(l){a=[l]}finally{try{n&&(s=r.return)&&(yield s.call(r))}finally{if(a)throw a[0]}}return e})}delete(t){return d(this,null,function*(){try{yield(yield ne()).removeEntry(t)}catch(e){if(e?.name!=="NotFoundError")throw e}})}},mt="cache";function ne(){return d(this,null,function*(){return(yield navigator.storage.getDirectory()).getDirectoryHandle(mt,{create:!0})})}function Oe(t,e){return d(this,null,function*(){let r=ht(gn),n,s;r.onmessage=l=>{l.data.ok?n(null):l.data.err&&s(l.data.err)},r.onerror=l=>{var o;return s?.((o=l.message)!=null?o:l)};let a=l=>new Promise((o,c)=>{n=o,s=c,r.postMessage(l,ut()?void 0:{transfer:"buf"in l&&l.buf?[l.buf.buffer]:[]})});return yield a({action:"open",filename:t,offset:e}),{write:l=>a({action:"write",buf:l}),writeAt:(l,o)=>a({action:"write-at",buf:o,pos:l}),close:()=>d(this,null,function*(){yield a({action:"close"}),r.terminate()})}})}var vn="fs.read_req",We="wllama_js",kn=`
if (!WebAssembly.Suspending) {
  // JSPI not available - stubs that keep the import/export tables valid.
  // Suspending wraps imports: identity is fine since async imports won't be called.
  WebAssembly.Suspending = function (fn) {
    // console.log(fn.toString());
    return fn;
  };
  // promising wraps exports: must return a Promise so ccall's ret.then() works.
  WebAssembly.promising = function (fn) {
    return function (...args) {
      try {
        return Promise.resolve(fn(...args));
      } catch (e) {
        return Promise.reject(e);
      }
    };
  };
}
`,me=class{constructor(t,e,r,n){f(this,"resources"),f(this,"logger"),f(this,"suppressNativeLog"),f(this,"taskQueue",[]),f(this,"taskId",1),f(this,"resultQueue",[]),f(this,"busy",!1),f(this,"exited",!1),f(this,"exitCtrl",new AbortController),f(this,"worker"),f(this,"multiThread"),f(this,"nbThread"),f(this,"useAsyncFile"),f(this,"fileBlobs",new Map),this.resources=t,this.nbThread=e,this.multiThread=e>0,this.logger=n,this.suppressNativeLog=r,this.useAsyncFile=re(t.compat)}compileWasm(){return d(this,null,function*(){let t=this.resources.wasmPath,e=()=>fetch(t,{credentials:"same-origin",signal:this.exitCtrl.signal});if(typeof WebAssembly.compileStreaming=="function")try{return yield WebAssembly.compileStreaming(e())}catch(n){this.throwIfExited(),this.logger.warn(`wasm streaming compile failed: ${n}; falling back to ArrayBuffer instantiation`)}let r=yield e();if(!r.ok)throw new Error(`Failed to fetch wasm from ${t}`);return yield WebAssembly.compile(yield r.arrayBuffer())})}getModuleCode(t){return d(this,null,function*(){let e;if(this.resources.jsPath)if(this.resources.jsPath.code)e=this.resources.jsPath.code;else if(ie(this.resources.jsPath)){let r=yield fetch(this.resources.jsPath,{signal:this.exitCtrl.signal});if(!r.ok)throw new Error(`Failed to fetch worker code from ${this.resources.jsPath}`);e=yield r.text()}else throw new Error("No JS code provided for worker");else return this.getEmbeddedModuleCode(t);return e.includes("var Module")?e:(this.logger.warn('The worker JS has no emscripten code, using the JS embedded in the wasm file. The "worker" option of setCompat() is no longer needed.'),this.getEmbeddedModuleCode(t))})}getEmbeddedModuleCode(t){let e=WebAssembly.Module.customSections(t,We);if(e.length===0)throw new Error(`The wasm file "${this.resources.wasmPath}" does not contain the JS code ("${We}" section). Make sure the wasm file comes from the same version of wllama.`);return new TextDecoder().decode(e[0])}throwIfExited(){if(this.exited)throw new _("The model was unloaded","model_not_loaded")}moduleInit(t,e){return d(this,null,function*(){let r,n;try{r=yield this.compileWasm(),n=kn+(yield this.getModuleCode(r))}catch(i){throw this.throwIfExited(),i}this.throwIfExited(),this.resources.noWebGPU&&(n='try{Object.defineProperty(WorkerNavigator.prototype,"gpu",{get:()=>({requestAdapter:async()=>null})});}catch(e){}'+n);let s=n.replace("var Module","var ___Module"),a={pathConfig:{"wllama.wasm":this.resources.wasmPath},nbThread:this.nbThread,compat:this.resources.compat},l=[`const RUN_OPTIONS = ${JSON.stringify(a)};`,wn,`function wModuleInit() { ${s}; return Module; }`,qe,_n].join(`;

`);this.worker=ht(l),this.worker.onmessage=this.onRecvMsg.bind(this),this.worker.onerror=this.logger.error;let o=yield this.pushTask({verb:"module.init",args:[new Blob([qe,`;
`,n],{type:"text/javascript"}),this.useAsyncFile,r,e],callbackId:this.taskId++}),c=[];for(let i of t){let h=!this.useAsyncFile,w=yield this.fileAlloc(i.name,i.blob.size,h,this.useAsyncFile?yn(i.blob):void 0);c.push(A({id:w},i)),this.useAsyncFile&&this.fileBlobs.set(i.name,i.blob)}return this.useAsyncFile||(yield Promise.all(c.map(i=>this.fileWrite(i.id,i.blob)))),o})}wllamaStart(){return d(this,null,function*(){let t=yield this.pushTask({verb:"wllama.start",args:[],callbackId:this.taskId++});return this.parseResult(t)})}wllamaAction(t,e){return d(this,null,function*(){let r=an(e),n=yield this.pushTask({verb:"wllama.action",args:[t,r],callbackId:this.taskId++}),s=sn(n);if(s._name==="erro_evt")throw new _(s.message,"inference_error");return s})}wllamaExit(){return d(this,null,function*(){this.worker&&this.worker.terminate(),this.exited=!0,this.exitCtrl.abort(),this.rejectAll(new _("The model was unloaded","model_not_loaded"))})}rpcServe(t,e){return d(this,null,function*(){yield this.pushTask({verb:"rpc.serve",args:[t,e],callbackId:this.taskId++})})}wllamaDebug(){return d(this,null,function*(){let t=yield this.pushTask({verb:"wllama.debug",args:[],callbackId:this.taskId++});return JSON.parse(t)})}fileAlloc(t,e,r,n){return d(this,null,function*(){return(yield this.pushTask({verb:"fs.alloc",args:[t,e,r,n],callbackId:this.taskId++})).fileId})}fileWrite(t,e){return d(this,null,function*(){let r=e.stream().getReader(),n=0;for(;;){let{done:s,value:a}=yield r.read();if(s)break;let l=a.byteLength;yield this.pushTask({verb:"fs.write",args:[t,a,n],callbackId:this.taskId++},[a.buffer]),n+=l}})}fileReadResponse(t,e,r){return d(this,null,function*(){var n;try{let s=this.fileBlobs.get(t);if(!s)throw new Error(`blob not found for name="${t}"`);let l=yield s.slice(e,e+r).arrayBuffer();this.worker.postMessage({verb:"fs.read_res",args:[l]},{transfer:[l]})}catch(s){this.logger.error("fileReadResponse failed, terminating worker:",s),(n=this.worker)==null||n.terminate(),this.worker=void 0,this.abort(`File read failed: ${s}`,s.stack||"")}})}parseResult(t){let e=JSON.parse(t);if(e&&e.error)throw new Me("Unknown error, please see console.log","");return e}pushTask(t,e){return new Promise((r,n)=>{if(this.exited){n(new _("The model was unloaded","model_not_loaded"));return}this.taskQueue.push({resolve:r,reject:n,param:t,buffers:e}),this.runTaskLoop()})}runTaskLoop(){return d(this,null,function*(){var t;if(!this.busy){for(this.busy=!0;;){let e=this.taskQueue.shift();if(!e)break;this.resultQueue.push(e),this.worker.postMessage(e.param,ut()?void 0:{transfer:(t=e.buffers)!=null?t:[]})}this.busy=!1}})}onRecvMsg(t){if(!t.data)return;let{verb:e,args:r}=t.data;if(e&&e.startsWith("console.")){if(this.suppressNativeLog)return;e.endsWith("debug")&&this.logger.debug(...r),e.endsWith("log")&&this.logger.log(...r),e.endsWith("warn")&&this.logger.warn(...r),e.endsWith("error")&&this.logger.error(...r);return}else if(e==="signal.abort"){let[l,o,c,i]=r;i&&this.logger.error(i);let h="",w=String(o).replace("Build with -sASSERTIONS for more info.","");l==="abort"?(w=`(ABORT) ${w}`,h=c.replace(/\|/g,`
`)):l==="exception"&&(h=c),this.logger.error(`Stack trace (${l}):
`+h),this.abort(w,h);return}if(e===vn){let[l,o,c]=r;this.fileReadResponse(l,o,c).catch(()=>{});return}let{callbackId:n,result:s,err:a}=t.data;if(n){let l=this.resultQueue.findIndex(o=>o.param.callbackId===n);if(l!==-1){let o=this.resultQueue.splice(l,1)[0];a?o.reject(a):o.resolve(s)}else this.logger.error(`Cannot find waiting task with callbackId = ${n}`)}}abort(t,e){this.rejectAll(new Me(t.length==0?"(unknown error)":t,e))}rejectAll(t){for(;this.resultQueue.length>0;){let e=this.resultQueue.pop();if(!e)break;e.reject(t)}for(;this.taskQueue.length>0;){let e=this.taskQueue.pop();if(!e)break;e.reject(t)}}},ke="https://huggingface.co",Mn=["Q4_K_M","Q8_0"];function Nn(t,e){return d(this,null,function*(){var r;let n=`${ke}/api/models/${t}/tree/main?recursive=true`,s={Accept:"application/json"};e&&(s.Authorization=`Bearer ${e}`);let a=yield fetch(n,{headers:s});if(!a.ok){let l=a.statusText;try{l=(r=(yield a.json()).error)!=null?r:l}catch{}throw new Error(`HF API error (${a.status}): ${l}`)}return a.json()})}function pe(t,e){let r=e.match(/^(.+)-(\d{5})-of-(\d{5})\.gguf$/i);if(!r)return e;let n=`${r[1]}-00001-of-${r[3]}.gguf`;return t.some(s=>s.path===n)?n:e}function ze(t,e,r){let n=t.filter(s=>{if(s.type!=="file"||!s.path.toLowerCase().endsWith(".gguf"))return!1;let a=s.path.toLowerCase().includes("mmproj");return r?a:!a});if(n.length===0)return null;if(e){let s=e.toUpperCase(),a=n.find(l=>l.path.toUpperCase().includes(s));return a?pe(n,a.path):null}for(let s of Mn){let a=n.find(l=>l.path.toUpperCase().includes(s));if(a)return pe(n,a.path)}return pe(n,n[0].path)}function pt(t){return d(this,null,function*(){let{repo:e,file:r,quant:n,mmprojFile:s,mmprojQuant:a,hfToken:l}=t,o=yield Nn(e,l),c=r??ze(o,n,!1);if(!c)throw new Error(`No GGUF file found in repo "${e}"`);let i={url:`${ke}/${e}/resolve/main/${c}`};if(s||a!==void 0){let h=s??ze(o,a,!0);h&&(i.mmprojUrl=`${ke}/${e}/resolve/main/${h}`)}if(l){let h=new URLSearchParams({token:l});i.url+=`?${h}`,i.mmprojUrl&&(i.mmprojUrl+=`?${h}`)}return i})}function _t(t,e){return d(this,null,function*(){if(!t.includes("/resolve/"))return;let r=t.replace("/resolve/","/raw/");try{let s=(yield fetch(r,{headers:e}).then(a=>a.text())).match(/^oid sha256:([0-9a-f]{64})$/m);return s?s[1]:void 0}catch{return}})}function _e(t){return{algorithm:"SHA-256",value:t}}var An=class{isSupported(){var t;return typeof navigator<"u"&&typeof((t=navigator.crossOriginStorage)==null?void 0:t.getFileHandle)=="function"}read(t){return d(this,null,function*(){try{return(yield navigator.crossOriginStorage.getFileHandle(_e(t))).getFile()}catch{return null}})}write(t,e){return d(this,null,function*(){let n=yield(yield navigator.crossOriginStorage.getFileHandle(_e(t),{create:!0,origins:"*"})).createWritable(),s=e.getReader();try{for(;;){let{done:a,value:l}=yield s.read();if(a)break;yield n.write(l)}}finally{yield n.close()}})}getSize(t){return d(this,null,function*(){try{return(yield(yield navigator.crossOriginStorage.getFileHandle(_e(t))).getFile()).size}catch{return-1}})}list(){return d(this,null,function*(){throw new Error("not implemented")})}delete(t){return d(this,null,function*(){throw new Error("not implemented")})}},Sn=class{constructor(){f(this,"cos",new An),f(this,"priv",new bn)}isSupported(){return this.priv.isSupported()}read(t,e){return d(this,null,function*(){if(e?.sha256&&this.cos.isSupported()){let r=yield this.cos.read(e.sha256);if(r)return r}return this.priv.read(t)})}write(t,e,r,n=0){return d(this,null,function*(){if(r?.sha256&&this.cos.isSupported()){if(n>0)throw new Error("COS backend cannot write at an offset");yield this.cos.write(r.sha256,e)}else yield this.priv.write(t,e,void 0,n)})}canWriteAt(t){return!(t?.sha256&&this.cos.isSupported())}openWriter(t,e,r){if(!this.canWriteAt(r))throw new Error("COS backend cannot write at an offset");return this.priv.openWriter(t,e)}getSize(t,e){return d(this,null,function*(){if(e?.sha256&&this.cos.isSupported()){let r=yield this.cos.getSize(e.sha256);if(r!==-1)return r}return this.priv.getSize(t)})}list(){return d(this,null,function*(){return this.priv.list()})}delete(t){return d(this,null,function*(){return this.priv.delete(t)})}},H="__metadata__",X="__partial__",En=5,Rn=4,se={partsMinSize:64*1024*1024,partSize:32*1024*1024,savePrefixEvery:256*1024*1024},gt="polyfill_for_older_version";function ge(t){if(t&&t.sha256)return{sha256:t.sha256}}var wt=class{constructor(t=[new Sn]){f(this,"sb");for(let e of t)if(e.isSupported()){this.sb=e;return}throw new Error("No supported storage backend found")}getNameFromURL(t){return d(this,null,function*(){return ye(t,"")})}write(t,e,r){return d(this,null,function*(){yield this.sb.write(t,e),yield this.writeMetadata(t,r)})}download(t){return d(this,arguments,function*(e,r={}){var n,s,a,l,o,c,i,h,w,y,p,u,m,v,g,b;let R=yield ye(e,""),I=yield _t(e,(n=r.headers)!=null?n:{}),U=I?{sha256:I}:void 0,B=(l=(a=(s=this.sb).canWriteAt)==null?void 0:a.call(s,U))!=null?l:!1,E=0,O="",G=yield this.sb.getSize(R,U);if(G!==-1){let x=yield this.readMetadata(R);if(x?.originalURL===e&&x.originalSize===G){let D=A(A({},x),(o=r.metadataAdditional)!=null?o:{});JSON.stringify(D)!==JSON.stringify(x)&&(yield this.writeMetadata(R,D));return}let M=x?null:yield this.readMetadata(`${X}${R}`),Y=Math.min((c=M?.contiguous)!=null?c:G,G);if(B&&M?.originalURL===e&&Be(M.etag)&&Y<M.originalSize)E=Y,O=M.etag;else{let D=yield fetch(e,A({method:"HEAD"},r.headers?{headers:r.headers}:{})),$=parseInt((i=D.headers.get("content-length"))!=null?i:"0",10),te=Ge(D.headers.get("etag")),ce=M?.contiguous===void 0||M.contiguous===$;if($>0&&$===G&&ce){yield this.writeMetadata(R,A({originalURL:e,originalSize:$,etag:te,sha256:I},(h=r.metadataAdditional)!=null?h:{}));return}yield this.sb.delete(R),yield this.sb.delete(`${H}${R}`)}}let W=(w=r.retries)!=null?w:En,z=r.progressCallback,F=0,N=0,C=0,j=E,L=E>0,T=E,S=B,k=$e(r.headers);for(;;){let x=!1;try{let M=yield fetch(e,A({headers:A(A({},k),E>0||S?{Range:`bytes=${E}-`}:{})},r.signal?{signal:r.signal}:{}));if(M.status===416&&E>0){E=0,L=!1;continue}if(!M.ok||!M.body)throw new je(`Failed to fetch ${e}: HTTP ${M.status}`);let Y=(y=M.headers.get("etag"))!=null?y:"",D=we(M);if(E>0){if(!(M.status===206&&Y===O&&D?.start===E)&&(E=0,L=!1,M.status===206)){yield M.body.cancel();continue}}else if(M.status===206&&!D){if(yield M.body.cancel(),!S)throw new Error(`A partial response that cannot be checked: ${e}`);S=!1;continue}else if(M.status===206&&D&&D.start!==0)throw yield M.body.cancel(),new Error(`Wrong range from the server: ${e}`);O=Y,F=M.status===206?(p=D?.total)!=null?p:0:parseInt((u=M.headers.get("content-length"))!=null?u:"0",10),L=B&&Be(O)&&F>0,L&&E===0&&(yield this.sb.delete(R),yield this.writeMetadata(`${X}${R}`,{originalURL:e,originalSize:F,etag:O})),N=E;let $=(m=r.connections)!=null?m:Rn;if(L&&M.status===206&&$>1&&F-E>=se.partsMinSize&&this.sb.openWriter){let V=0;if(yield this.downloadParts({url:e,fileKey:R,hint:U,response:M,offset:E,total:F,etag:O,connections:$,options:r,onBytes:K=>{N+=K;let Q=Date.now();z&&Q-V>100&&(V=Q,z({loaded:N,total:F}))},onPrefix:K=>T=K}),z?.({loaded:N,total:F}),N<F)throw new Error(`Incomplete download: ${N} of ${F} bytes`);break}let te=0,ce=new TransformStream({transform(V,K){if(N+=V.byteLength,z){let Q=Date.now();Q-te>100&&(te=Q,z({loaded:N,total:F}))}K.enqueue(V)},flush(){z?.({loaded:N,total:F||N})}});if(x=!0,yield this.sb.write(R,M.body.pipeThrough(ce),U,E),F>0&&N<F)throw new Error(`Incomplete download: ${N} of ${F} bytes`);break}catch(M){if(M instanceof je||((v=r.signal)==null?void 0:v.aborted)||M?.name==="QuotaExceededError"||M?.name==="NoModificationAllowedError")throw M;let D=L?yield this.sb.getSize(R,U):0,$=Math.min(D,x?N:T);if(T=$,$>j?(C=0,j=$):C++,W===0||C>W)throw M;E=Math.max($,0),C>0&&(yield on(1e3*Ot(2,C-1)),(g=r.signal)==null||g.throwIfAborted())}}let P=A({originalURL:e,originalSize:F||N,etag:Ge(O)},(b=r.metadataAdditional)!=null?b:{});I&&(P.sha256=I),yield this.writeMetadata(R,P),yield this.sb.delete(`${H}${X}${R}`)})}downloadParts(t){return d(this,null,function*(){var e,r,n,s;let{url:a,fileKey:l,offset:o,total:c,etag:i}=t,h=se.partSize,w=Math.ceil((c-o)/h),y=N=>[o+N*h,Math.min(c,o+(N+1)*h)],p=Promise.resolve(),u=N=>p=p.then(()=>this.writeMetadata(`${X}${l}`,{originalURL:a,originalSize:c,etag:i,contiguous:N}));yield u(o),t.onPrefix(o);let m=yield this.sb.openWriter(l,o,t.hint),v=new AbortController,g=()=>v.abort();(e=t.options.signal)==null||e.addEventListener("abort",g);let b=new Array(w).fill(!1),R=0,I=o,U=N=>d(this,null,function*(){for(b[N]=!0;R<w&&b[R];)R++;let C=Math.min(c,o+R*h);t.onPrefix(C),C-I>=se.savePrefixEvery&&(I=C,yield u(C))}),B=(N,C,j)=>d(this,null,function*(){let L=N.getReader(),T=()=>L.cancel().catch(()=>{});v.signal.addEventListener("abort",T);let S=C;try{for(;S<j;){let{done:k,value:P}=yield L.read();if(k&&v.signal.aborted)throw new DOMException("Aborted","AbortError");if(k)throw new Error(`Incomplete part: ${S} of ${j} bytes`);let x=Math.min(P.byteLength,j-S);yield m.write(S,P.subarray(0,x)),S+=x,t.onBytes(x)}}finally{v.signal.removeEventListener("abort",T),L.cancel().catch(()=>{})}}),E=1,O=()=>d(this,null,function*(){for(var N,C,j,L;E<w;){let T=E++,[S,k]=y(T),P=yield fetch(a,{headers:q(A({},$e(t.options.headers)),{Range:`bytes=${S}-${k-1}`}),signal:v.signal});if(P.status!==206||!P.body||((N=P.headers.get("etag"))!=null?N:"")!==i||((C=we(P))==null?void 0:C.start)!==S||((j=we(P))==null?void 0:j.total)!==c)throw(L=P.body)==null||L.cancel().catch(()=>{}),new Error(`The file changed on the server or the range is not supported: ${a}`);yield B(P.body,S,k),yield U(T)}}),W=[d(this,null,function*(){yield B(t.response.body,...y(0)),yield U(0),yield O()}),...Array.from({length:t.connections-1},O)].map(N=>N.catch(C=>{throw v.abort(),C})),z=yield Promise.allSettled(W);(r=t.options.signal)==null||r.removeEventListener("abort",g),yield m.close();let F=z.flatMap(N=>N.status==="rejected"?[N.reason]:[]);if(F.length>0)throw(n=t.options.signal)!=null&&n.aborted?t.options.signal.reason:(s=F.find(N=>N?.name!=="AbortError"))!=null?s:F[0]})}open(t){return d(this,null,function*(){let e=ge(yield this.getMetadata(t)),r=yield this.sb.read(t,e);if(r)return r;let n=yield ye(t,""),s=ge(yield this.getMetadata(n));return this.sb.read(n,s)})}getSize(t){return d(this,null,function*(){let e=ge(yield this.getMetadata(t));return this.sb.getSize(t,e)})}getMetadata(t){return d(this,null,function*(){let e=yield this.readMetadata(t);if(e)return e;let r=yield this.sb.getSize(t);return r>0?{etag:gt,originalSize:r,originalURL:""}:null})}readMetadata(t){return d(this,null,function*(){let e=yield this.sb.read(`${H}${t}`);if(!e)return null;try{return yield new Response(e).json()}catch{return null}})}list(){return d(this,null,function*(){let t=yield this.sb.list(),e={};for(let{key:n}of t)if(n.startsWith(H)){let s=yield this.sb.read(n);if(s){let a=yield new Response(s).json().catch(()=>null);e[n.slice(H.length)]=a}}let r=[];for(let{key:n,size:s}of t)n.startsWith(H)||r.push({name:n,size:s,metadata:e[n]||{originalSize:s,originalURL:"",etag:""}});return r})}clear(){return d(this,null,function*(){yield this.deleteMany(()=>!0)})}delete(t){return d(this,null,function*(){let e=yield this.getNameFromURL(t);yield this.deleteMany(r=>r.name===t||r.name===e)})}deleteMany(t){return d(this,null,function*(){let e=yield this.list();for(let r of e)t(r)&&(yield this.sb.delete(r.name),yield this.sb.delete(`${H}${r.name}`),yield this.sb.delete(`${H}${X}${r.name}`))})}writeMetadata(t,e){return d(this,null,function*(){let r=new Blob([JSON.stringify(e)],{type:"text/plain"});yield this.sb.write(`${H}${t}`,r.stream())})}},yt=wt,je=class extends Error{};function $e(t){return Object.fromEntries(Object.entries(t??{}).filter(([e])=>e.toLowerCase()!=="range"))}function Ge(t){return(t||"").replace(/[^A-Za-z0-9]/g,"")}function Be(t){return!!t&&!t.startsWith("W/")}function we(t){var e;let r=/^bytes (\d+)-\d+\/(\d+|\*)$/.exec((e=t.headers.get("content-range"))!=null?e:"");return r?{start:parseInt(r[1],10),total:r[2]==="*"?0:parseInt(r[2],10)}:null}function ye(t,e){return d(this,null,function*(){let r=yield crypto.subtle.digest("SHA-1",new TextEncoder().encode(t)),s=Array.from(new Uint8Array(r)).map(a=>a.toString(16).padStart(2,"0")).join("");return`${e}${s}_${t.split("/").pop()}`})}var xn=3,bt=(t=>(t.VALID="valid",t.INVALID="invalid",t.DELETED="deleted",t))(bt||{}),oe=class{constructor(t,e,r,n,s={}){f(this,"modelManager"),f(this,"url"),f(this,"mmprojUrl"),f(this,"draftUrl"),f(this,"loraUrls"),f(this,"size"),f(this,"files");var a;this.modelManager=t,this.url=e,this.mmprojUrl=r,this.draftUrl=s.draftUrl,this.loraUrls=(a=s.loraUrls)!=null?a:[],n?(this.files=this.getAllFiles(n),this.size=ue(this.files.map(l=>l.metadata.originalSize))):(this.files=[],this.size=0)}open(){return d(this,null,function*(){if(this.size===-1)throw new _("Model is deleted from the cache; Call ModelManager.downloadModel to re-download the model","load_error");let t=[];for(let e of this.files){let r=yield this.modelManager.cacheManager.open(e.name);if(!r)throw new Error(`Failed to open file ${e.name}; Hint: the model may be invalid, please refresh it`);t.push(r)}return t})}validate(){let t=this.getAllUrls().length;if(this.size===-1)return"deleted";if(this.size<16||this.files.length!==t)return"invalid";for(let e of this.files)if(!e.metadata||e.metadata.originalSize!==e.size)return"invalid";return"valid"}refresh(){return d(this,arguments,function*(t={}){var e;let r=this.getAllUrls(),n=r.map((i,h)=>({url:i,index:h}));this.modelManager.logger.debug("Downloading model files:",r);let s=(e=this.modelManager.params.parallelDownloads)!=null?e:xn,a=yield this.getTotalDownloadSize(r),l=[],o=()=>d(this,null,function*(){for(;n.length>0;){let i=n.shift();if(!i)break;yield this.modelManager.cacheManager.download(i.url,q(A({},t),{metadataAdditional:{originalURL:i.url,mmprojURL:this.mmprojUrl,draftURL:this.draftUrl,loraURLs:this.loraUrls.length?this.loraUrls:void 0},progressCallback:({loaded:h})=>{var w;l[i.index]=h,(w=t.progressCallback)==null||w.call(t,{loaded:ue(l),total:a})}}))}}),c=[];for(let i=0;i<s;i++)c.push(o()),l.push(0);if(yield Promise.all(c),this.files=this.getAllFiles(yield this.modelManager.cacheManager.list()),this.files.length!==r.length)throw new Error(`Model file not found after download: ${this.url}`);this.size=this.files.reduce((i,h)=>i+h.metadata.originalSize,0)})}remove(){return d(this,null,function*(){this.files=this.getAllFiles(yield this.modelManager.cacheManager.list()),yield this.modelManager.cacheManager.deleteMany(t=>!!this.files.find(e=>e.name===t.name)),this.size=-1})}getAllUrls(){let t=[...Ee.parseModelUrl(this.url)];return this.mmprojUrl&&t.push(this.mmprojUrl),this.draftUrl&&t.push(this.draftUrl),t.push(...this.loraUrls),[...new Set(t)]}getAllFiles(t){let e=[];for(let r of this.getAllUrls()){let n=t.find(s=>s.metadata.originalURL===r);n&&e.push(n)}return e}getTotalDownloadSize(t){return d(this,null,function*(){let r=(yield Promise.all(t.map(n=>fetch(n,{method:"HEAD"})))).map(n=>Number(n.headers.get("content-length")||"0"));return ue(r)})}},Ee=class vt{constructor(e={}){f(this,"cacheManager"),f(this,"params"),f(this,"logger"),this.cacheManager=e.cacheManager||new yt,this.params=e,this.logger=e.logger||console}static parseModelUrl(e){var r;if(Array.isArray(e))return e;let n=/-(\d{5})-of-(\d{5})\.gguf(?:\?.*)?$/,s=e.match(/\.gguf(\?.*)?$/),a=(r=s?.[1])!=null?r:"",l=e.match(n);if(!l)return[e];let o=e.replace(n,""),c=l[2];return Array.from({length:Number(c)},(h,w)=>(w+1).toString().padStart(5,"0")).map(h=>`${o}-${h}-of-${c}.gguf${a}`)}getModels(){return d(this,arguments,function*(e={}){var r;let n=yield this.cacheManager.list(),s=[];for(let a of n){if(!a.metadata.originalURL)continue;let l=vt.parseModelUrl(a.metadata.originalURL),o=a.metadata.mmprojURL,c=l.length===1||l[0]===a.metadata.originalURL,i=a.metadata.originalURL===a.metadata.draftURL||!!((r=a.metadata.loraURLs)!=null&&r.includes(a.metadata.originalURL));c&&!i&&s.push(new oe(this,a.metadata.originalURL,o,n,{draftUrl:a.metadata.draftURL,loraUrls:a.metadata.loraURLs}))}return e.includeInvalid||(s=s.filter(a=>a.validate()==="valid")),s})}downloadModel(e){return d(this,arguments,function*(r,n={}){let s=ie(r)?{url:r}:r;if(!dt(s.url))throw new _(`Invalid model URL: ${s.url}; URL must ends with ".gguf"`,"download_error");let a=new oe(this,s.url,s.mmprojUrl,void 0,{draftUrl:s.draftUrl,loraUrls:s.loraUrls});return a.validate()!=="valid"&&(yield a.refresh(n)),a})}getModelOrDownload(e){return d(this,arguments,function*(r,n={}){var s;let a=yield this.getModels(),l=(c,i)=>c.length===i.length&&c.every((h,w)=>h===i[w]),o=a.find(c=>{var i;return c.url===r.url&&c.mmprojUrl===r.mmprojUrl&&c.draftUrl===r.draftUrl&&l(c.loraUrls,(i=r.loraUrls)!=null?i:[])});return o?((s=n.progressCallback)==null||s.call(n,{loaded:o.size,total:o.size}),o):this.downloadModel(r,n)})}clear(){return d(this,null,function*(){yield this.cacheManager.clear()})}},kt=(t=>(t[t.DEBUG=1]="DEBUG",t[t.INFO=2]="INFO",t[t.WARN=3]="WARN",t[t.ERROR=4]="ERROR",t))(kt||{}),He={wasm:"https://cdn.jsdelivr.net/npm/@wllama/wllama-compat@4.0.0/wasm/wllama.wasm"},Cn=q(A({},console),{debug:()=>{}}),_=class extends Error{constructor(t,e="unknown_error"){super(t),f(this,"type"),this.type=e}},ee=class extends Error{constructor(){super("Operation aborted"),f(this,"name","AbortError")}},Me=class extends Error{constructor(t,e){super(t),f(this,"name","RuntimeError"),f(this,"stack"),this.stack=e}},Mt=t=>{let e=new Int16Array(t.length);for(let s=0;s<t.length;s++)e[s]=Math.max(-1,Math.min(1,t[s]))*32767;let r=new Uint8Array(e.buffer),n="";for(let s=0;s<r.length;s+=32768)n+=String.fromCharCode(...r.subarray(s,s+32768));return btoa(n)},Pn=t=>{let e=atob(t),r=new Uint8Array(e.length);for(let s=0;s<e.length;s++)r[s]=e.charCodeAt(s);let n=new Int16Array(r.buffer,0,r.length>>1);return Float32Array.from(n,s=>s/32768)},Fn=8,Tn=20,Nt=class{constructor(t,e){this.proxy=t,this.reqId=e,f(this,"closed",!1),f(this,"pending",[]),f(this,"wakeUp",()=>{}),f(this,"sent",!1)}send(t){return d(this,null,function*(){if(!(yield this.proxy.wllamaAction("realtime_send",{_name:"rtsd_req",req_id:this.reqId,data_json:JSON.stringify(t)})).success)throw new _("Realtime session is closed","inference_error");this.sent=!0,this.wakeUp()})}appendAudio(t){return d(this,null,function*(){yield this.send({type:"input_audio_buffer.append",audio:Mt(t)})})}events(){return Ae(this,null,function*(){let t=0;for(;this.pending.length>0||!this.closed;){if(this.pending.length>0){yield this.pending.shift();continue}let e=yield new J(this.proxy.wllamaAction("get_result",{_name:"gres_req",req_id:this.reqId}));e.has_more||(this.closed=!0),this.sent&&(this.sent=!1,t=0),e.data_json?(t=0,this.pending.push(...JSON.parse(e.data_json))):++t>Fn&&(yield new J(new Promise(r=>{let n=setTimeout(r,Tn);this.wakeUp=()=>{clearTimeout(n),r()}})))}})}close(){return d(this,null,function*(){this.closed||(this.closed=!0,this.pending=[],this.wakeUp(),yield this.proxy.wllamaAction("cancel",{_name:"cncl_req",req_id:this.reqId}))})}},At=class Ne{constructor(e,r={}){f(this,"cacheManager"),f(this,"modelManager"),f(this,"compat",null),f(this,"proxy",null),f(this,"rpcWorkers",[]),f(this,"exitCount",0),f(this,"config"),f(this,"pathConfig"),f(this,"useMultiThread",!1),f(this,"nbThreads",1),f(this,"useEmbeddings",!1),f(this,"useRerank",!1),f(this,"loadedContextInfo",null),f(this,"seed"),f(this,"bosToken",-1),f(this,"eosToken",-1),f(this,"eotToken",-1),f(this,"eogTokens",new Set),f(this,"addBosToken",!1),f(this,"addEosToken",!1),f(this,"mediaMarker"),f(this,"chatTemplate"),f(this,"metadata"),f(this,"hasEncoder",!1),f(this,"decoderStartToken",-1),f(this,"chatTemplateKwargs",{});var n,s,a;if(hn(),!e)throw new _("AssetsPathConfig is required");this.pathConfig=e,this.config=r,this.cacheManager=(n=r.cacheManager)!=null?n:new yt,this.modelManager=(a=r.modelManager)!=null?a:new Ee({cacheManager:this.cacheManager,logger:(s=r.logger)!=null?s:console,parallelDownloads:r.parallelDownloads,allowOffline:r.allowOffline}),this.setCompat("default")}logger(){var e;return(e=this.config.logger)!=null?e:console}checkModelLoaded(){if(!this.isModelLoaded())throw new _("loadModel() is not yet called","model_not_loaded")}static getLibllamaVersion(){return fe}setCompat(e,r){this.compat=e==="default"?He:e}isModelLoaded(){return!!this.proxy&&!!this.metadata}getBOS(){return this.bosToken}getEOS(){return this.eosToken}getEOT(){return this.eotToken}isTokenEOG(e){return e===this.eosToken||e===this.eotToken||this.eogTokens.has(e)}getDecoderStartToken(){return this.decoderStartToken}getModelMetadata(){return this.checkModelLoaded(),this.metadata}isMultithread(){return this.checkModelLoaded(),this.useMultiThread}getNumThreads(){return this.checkModelLoaded(),this.useMultiThread?this.nbThreads:1}isEncoderDecoderArchitecture(){return this.checkModelLoaded(),this.hasEncoder}mustAddBosToken(){return this.checkModelLoaded(),this.addBosToken}mustAddEosToken(){return this.checkModelLoaded(),this.addEosToken}getChatTemplate(){var e;return this.checkModelLoaded(),(e=this.chatTemplate)!=null?e:null}isSupportWebGPU(){return Ue()}loadModelFromUrl(e){return d(this,arguments,function*(r,n={}){var s;let a=ie(r)?{url:r}:r,o=((s=n.useCache)!=null?s:!0)?yield this.modelManager.getModelOrDownload(a,n):yield this.modelManager.downloadModel(a,n);return yield this.loadModel(o,n)})}loadModelFromHF(e){return d(this,arguments,function*(r,n={}){let s=yield pt(r);return yield this.loadModelFromUrl(s,n)})}loadModel(e){return d(this,arguments,function*(r,n={}){var s,a,l,o,c,i,h,w,y,p,u,m,v;let g;if(r instanceof oe){let k=r;g=yield k.open();let P=k.draftUrl?k.files.findIndex(x=>x.metadata.originalURL===k.draftUrl):-1;if(P>=0){let[x]=g.splice(P,1);n=q(A({},n),{spec_draft_model:(s=n.spec_draft_model)!=null?s:x})}}else g=[...r];if(g.some(k=>k.size===0))throw new _("Input model (or splits) must be non-empty Blob or File","load_error");if(!this.pathConfig.default)throw new _('"default" is missing from pathConfig',"load_error");if(this.proxy)throw new _("Module is already initialized","load_error");let b=yield Ie(),R=Math.floor((navigator.hardwareConcurrency||1)/2),I=(a=n.n_threads)!=null?a:R;this.nbThreads=I,this.useMultiThread=b&&I>1;let U=((l=n.lora_adapters)!=null?l:[]).map(k=>A({},k)),B=U.flatMap(k=>k.blob?[k.blob]:[]),E;try{E=yield cn(g,n.spec_draft_model instanceof Blob?n.spec_draft_model:void 0,B)}catch(k){throw new _(k.message,"load_error")}let O=0,G=[...U.map(k=>{var P;let x=k.blob?`/models/${E.loras[O++].name}`:k.path;if(!x)throw new _("A LoRA adapter needs a path or a blob","load_error");return{path:x,scale:(P=k.scale)!=null?P:1}}),...E.loras.slice(B.length).map(k=>({path:`/models/${k.name}`,scale:1}))],W=this.getWorkerResources();n.n_gpu_layers===0?W.noWebGPU=!0:he()&&Ue()&&(W.compat||le())&&this.logger().warn("WebGPU on Firefox is slower than on other browsers, due to a Firefox bug (https://bugzilla.mozilla.org/show_bug.cgi?id=1870699). wllama works around most of it, see https://github.com/ngxson/wllama/issues/296");let z=this.pickRpcWorkers(n,W),F=n.rpc_workers===void 0?this.autoRpcMemMax(E.llm,W):void 0;this.proxy=new me(W,this.useMultiThread?I:0,(o=this.config.suppressNativeLog)!=null?o:!1,this.logger());let N=(c=n.log_level)!=null?c:2;this.config.suppressNativeLog&&(N=9999);let C=this.proxy,j=[],L=()=>d(this,null,function*(){if(this.proxy===C)yield this.exit();else{yield C.wllamaExit();for(let k of j)yield k.wllamaExit()}}),T;try{let k=yield this.startRpcWorkers(z,W,j);yield C.moduleInit(E.all,k),this.logger().debug("Calling wllamaStart...");let P=yield C.wllamaStart();if(!P.success)throw new _(`Error while calling start function, result = ${P}`);if(yield this.checkWasmVersion(P.version),this.logger().debug("Loading model..."),T=yield C.wllamaAction("load",{_name:"load_req",log_level:N,use_mmap:!re(W.compat),use_mlock:!1,n_gpu_layers:(i=n.n_gpu_layers)!=null?i:99999,token_embd_on_gpu:(h=n.token_embd_on_gpu)!=null?h:!0,rpc_mem_max:F,n_ctx:(w=n.n_ctx)!=null?w:1024,n_threads:this.useMultiThread?I:1,n_ctx_auto:!1,mmproj_path:E.mmproj?`/models/${ot}`:void 0,model_paths:E.llm.map(x=>`models/${x.name}`),embeddings:n.embeddings,offload_kqv:n.offload_kqv,n_batch:n.n_batch,n_ubatch:n.n_ubatch,pooling_type:n.pooling_type,rope_scaling_type:n.rope_scaling_type,rope_freq_base:n.rope_freq_base,rope_freq_scale:n.rope_freq_scale,yarn_ext_factor:n.yarn_ext_factor,yarn_attn_factor:n.yarn_attn_factor,yarn_beta_fast:n.yarn_beta_fast,yarn_beta_slow:n.yarn_beta_slow,yarn_orig_ctx:n.yarn_orig_ctx,cache_type_k:n.cache_type_k,cache_type_v:n.cache_type_v,n_parallel:(y=n.n_parallel)!=null?y:4,kv_unified:(p=n.kv_unified)!=null?p:!0,flash_attn:n.flash_attn,swa_full:n.swa_full,chat_template:n.chat_template,jinja:n.jinja,reasoning:n.reasoning,image_min_tokens:n.image_min_tokens,image_max_tokens:n.image_max_tokens,warmup:n.warmup,no_kv_offload:n.no_kv_offload,mmproj_offload:n.mmproj_offload,cont_batching:n.cont_batching,n_keep:n.n_keep,ctx_shift:n.ctx_shift,cache_idle_slots:n.cache_idle_slots,n_cache_reuse:n.n_cache_reuse,lora_paths:G.length?G.map(x=>x.path):void 0,lora_scales:G.length?G.map(x=>{var M;return(M=x.scale)!=null?M:1}):void 0,lora_init_without_apply:n.lora_init_without_apply,spec_draft_model:E.draft?`/models/${it}`:n.spec_draft_model,spec_draft_ngl:n.spec_draft_ngl,spec_draft_n_max:n.spec_draft_n_max,spec_draft_n_min:n.spec_draft_n_min,spec_draft_p_min:n.spec_draft_p_min,spec_draft_threads:n.spec_draft_threads,spec_draft_threads_batch:n.spec_draft_threads_batch,spec_type:(m=n.spec_type)!=null?m:(u=E.draft)==null?void 0:u.spec_type,spec_ngram_simple_size_n:n.spec_ngram_simple_size_n,spec_ngram_simple_size_m:n.spec_ngram_simple_size_m,spec_ngram_simple_min_hits:n.spec_ngram_simple_min_hits,spec_ngram_mod_n_min:n.spec_ngram_mod_n_min,spec_ngram_mod_n_max:n.spec_ngram_mod_n_max,spec_ngram_mod_n_match:n.spec_ngram_mod_n_match,kv_overrides_keys:n.kv_overrides?Object.keys(n.kv_overrides):void 0,kv_overrides_vals:n.kv_overrides?Object.values(n.kv_overrides):void 0,reasoning_budget_tokens:n.reasoning_budget_tokens,reasoning_budget_message:n.reasoning_budget_message,reasoning_format:n.reasoning_format,skip_chat_parsing:n.skip_chat_parsing,prefill_assistant:n.prefill_assistant}),!T.success&&!T.n_rpc_workers)throw new _("Failed to load model","load_error")}catch(k){throw yield L(),k}if(!T.success){this.logger().debug(`The model does not fit in one wasm instance, using ${T.n_rpc_workers} rpc workers`);let k=this.exitCount;if(yield L(),this.exitCount!==k+1)throw new _("exit() was called while the model was loading","load_error");return yield this.loadModel(g,q(A({},n),{rpc_workers:T.n_rpc_workers}))}let S=q(A({},T),{metadata:{}});for(let k=0;k<T.metadata_key.length;k++)S.metadata[T.metadata_key[k]]=T.metadata_val[k];this.seed=n.seed,this.bosToken=S.token_bos,this.eosToken=S.token_eos,this.eotToken=S.token_eot,this.useEmbeddings=!!n.embeddings,this.useRerank=n.pooling_type=="rank",this.metadata={hparams:{nVocab:S.n_vocab,nCtxTrain:S.n_ctx_train,nEmbd:S.n_embd,nLayer:S.n_layer},meta:S.metadata},this.hasEncoder=!!S.has_encoder,this.decoderStartToken=S.token_decoder_start,this.addBosToken=S.add_bos_token,this.addEosToken=S.add_eos_token,this.chatTemplate=S.metadata["tokenizer.chat_template"],this.loadedContextInfo=S,this.eogTokens=new Set(S.list_tokens_eog),this.mediaMarker=S.media_marker,this.chatTemplateKwargs=(v=n.default_template_kwargs)!=null?v:{},this.logger().debug({loadedCtxInfo:S})})}getLoadedContextInfo(){if(this.checkModelLoaded(),!this.loadedContextInfo)throw new _("Loaded context info is not available");return A({},this.loadedContextInfo)}createEmbedding(e){return d(this,null,function*(){if(this.checkModelLoaded(),!this.useEmbeddings)throw new _("Embeddings is not enabled. Please set it via LoadModelParams.embeddings");if(e.embd_normalize!==void 0&&(!Number.isInteger(e.embd_normalize)||e.embd_normalize<-1))throw new _("embd_normalize must be an integer >= -1","inference_error");let{input:r,files:n}=this.prepareEmbeddingInput(e.input),s=yield this.proxy.wllamaAction("embedding",{_name:"embd_req",data_json:JSON.stringify(q(A({},e),{input:r})),files:n.map(a=>new Uint8Array(a))});if(!s.success)throw new _(s.message||"Model failed to start inference","inference_error");return yield this.getResponse(e,!1,s.req_id)})}createRerank(e){return d(this,null,function*(){var r,n;if(this.checkModelLoaded(),!this.useEmbeddings||!this.useRerank)throw new _("Rerank is not enabled. Please set it via LoadModelParams: embeddings = true and pooling_type = rank");let s=(r=e.top_n)!=null?r:e.documents.length,a=0,l=[];for(let o=0;o<e.documents.length;o++){let c=yield this.proxy.wllamaAction("rerank",{_name:"rrnk_req",data_json:JSON.stringify({query:e.query,document:e.documents[o]})});if(!c.success)throw new _("Model failed to start reranking","inference_error");let{score:i,tokens_evaluated:h}=yield this.getSingleResult(c.req_id,"reranking");a+=h,l.push({index:o,score:i})}return l.sort((o,c)=>c.score-o.score),{model:(n=this.getModelMetadata().meta["general.name"])!=null?n:"",object:"list",usage:{prompt_tokens:a,total_tokens:a},results:l.slice(0,s).map(({index:o,score:c})=>({index:o,relevance_score:c}))}})}createSystemOne(e){return d(this,null,function*(){this.checkModelLoaded();let r=yield this.proxy.wllamaAction("systemone",{_name:"sys1_req",data_json:JSON.stringify(e)});if(!r.success)throw new _("Model failed to start systemone","inference_error");return yield this.getSingleResult(r.req_id,"systemone")})}createSpeech(e){return d(this,null,function*(){this.checkModelLoaded();let r=this.getSpeechChunks(e,this.proxy);if(e.stream)return r;try{for(var n=Qe(r),s,a,l;s=!(a=yield n.next()).done;s=!1){let o=a.value;if(o.final)return{audio:o.audio,sample_rate:o.sample_rate}}}catch(o){l=[o]}finally{try{s&&(a=n.return)&&(yield a.call(n))}finally{if(l)throw l[0]}}throw new _("No speech result received","inference_error")})}createTranscription(e){return d(this,null,function*(){if(this.checkModelLoaded(),!this.supportInputModality("audio"))throw new _("Audio input is not supported by the loaded model","inference_error");if(e.stream&&e.onData)yield this.createCompletionImpl(e);else return e.stream?yield this.createCompletionGenerator(e):yield this.createCompletionImpl(q(A({},e),{stream:!1}))})}createRealtimeSession(){return d(this,arguments,function*(e={}){this.checkModelLoaded();let r=this.seed!==void 0?{seed:this.seed}:{},n=yield this.proxy.wllamaAction("realtime_start",{_name:"rtst_req",data_json:JSON.stringify(A(A({},r),e))});if(!n.success)throw new _(n.message||"Model failed to start realtime session","inference_error");return new Nt(this.proxy,n.req_id)})}createChatCompletion(e){return d(this,null,function*(){var r;if(Object.keys(this.chatTemplateKwargs).length>0&&(e=q(A({},e),{chat_template_kwargs:A(A({},this.chatTemplateKwargs),(r=e.chat_template_kwargs)!=null?r:{})})),e.stream&&e.onData)yield this.createCompletionImpl(e);else return e.stream?yield this.createCompletionGenerator(e):yield this.createCompletionImpl(q(A({},e),{stream:!1}))})}createCompletion(e){return d(this,null,function*(){if(e.stream&&e.onData)yield this.createCompletionImpl(e);else return e.stream?yield this.createCompletionGenerator(e):yield this.createCompletionImpl(q(A({},e),{stream:!1}))})}createCompletionImpl(e){return d(this,null,function*(){this.checkModelLoaded();let r=!!e.stream,n=!!e.messages,s=!!e.file,a={};this.seed!==void 0&&(a.seed=this.seed);let l=[];if(s){let c=e,{file:i}=c,h=Re(c,["file"]);l=[i];let w={};for(let y of["stream","max_tokens","temperature"])h[y]!==void 0&&(w[y]=String(h[y]));e=A(A({},h),w)}if(n){let c=this.prepareMultimodalInput(e);e=c.params,l=c.files}let o=yield this.proxy.wllamaAction("completion",{_name:"cmpl_req",is_chat:n,is_asr:s,data_json:JSON.stringify(A(A({},e),a)),files:l.map(c=>new Uint8Array(c))});if(!o.success)throw new _("Model failed to start inference","inference_error");return yield this.getResponse(e,r,o.req_id)})}createCompletionGenerator(e){return new Promise(r=>{let n=mn(s=>{this.createCompletionImpl(q(A({},e),{onData:a=>s(a)})).then(()=>s(void 0,!0)).catch(a=>s(void 0,!1,a))});r(n())})}supportInputModality(e){if(this.checkModelLoaded(),e==="image")return!!this.loadedContextInfo.has_image_input;if(e==="audio")return!!this.loadedContextInfo.has_audio_input;if(e==="video")return!!this.loadedContextInfo.has_video_input;throw new _("Unsupported modality: "+e,"unknown_error")}saveSlotState(e=0){return d(this,null,function*(){this.checkModelLoaded();let r=yield this.proxy.wllamaAction("slot_save",{_name:"slsv_req",id_slot:e});if(!r.success)throw new _(r.message||"Failed to save slot state","inference_error");return r.data})}restoreSlotState(e,r=0){return d(this,null,function*(){this.checkModelLoaded();let n=yield this.proxy.wllamaAction("slot_restore",{_name:"slrs_req",id_slot:r,data:e});if(!n.success)throw new _(n.message||"Failed to restore slot state","inference_error");return n.n_tokens})}tokenize(e){return d(this,arguments,function*(r,n={}){var s,a,l;this.checkModelLoaded();let o=yield this.proxy.wllamaAction("tokenize",{_name:"tokn_req",data_json:JSON.stringify({content:r,add_special:(s=n.addSpecial)!=null?s:!1,parse_special:(a=n.parseSpecial)!=null?a:!0,with_pieces:(l=n.withPieces)!=null?l:!1})});return JSON.parse(o.data_json).tokens})}detokenize(e){return d(this,null,function*(){this.checkModelLoaded();let r=yield this.proxy.wllamaAction("detokenize",{_name:"dtkn_req",data_json:JSON.stringify({tokens:e})});return JSON.parse(r.data_json).content})}exit(){return d(this,null,function*(){this.exitCount++;let e=this.proxy,r=this.rpcWorkers;this.proxy=null,this.rpcWorkers=[],yield e?.wllamaExit();for(let n of r)yield n.wllamaExit()})}pickRpcWorkers(e,r){if(e.rpc_workers!==void 0){let n=e.rpc_workers;if(!Number.isInteger(n)||n<0||n>Le)throw new _(`rpc_workers must be an integer from 0 to ${Le}`,"load_error");if(e.rpc_workers>0&&!this.useMultiThread)throw new _("rpc_workers needs multi-thread, see the Cross-Origin headers in README","load_error");if(e.rpc_workers>0&&!re(r.compat))throw new _(Ne.RPC_NEEDS_ASYNC_READ,"load_error");return e.rpc_workers}return 0}autoRpcMemMax(e,r){let n=e.reduce((s,a)=>s+a.blob.size,0);if(!(n<De.autoMinSize)){if(!re(r.compat)){if(n>=Xe.maxFileSize)throw new _(Ne.RPC_NEEDS_ASYNC_READ,"load_error");return}return this.useMultiThread?De.mainMemMax:void 0}}startRpcWorkers(e,r,n){return d(this,null,function*(){var s;if(e<=0)return;let a=16*1024*1024,l=64,o=this.useMultiThread?this.nbThreads:0,c=[];for(let h=0;h<e;h++){let w=5001+h,y=new SharedArrayBuffer(l+2*a),p=new me(q(A({},r),{noWebGPU:!0}),o,(s=this.config.suppressNativeLog)!=null?s:!1,this.logger());this.rpcWorkers.push(p),n.push(p),yield p.moduleInit([],{env:{},channels:[{port:w,sab:y,role:"server"}]}),yield p.rpcServe(w,Math.max(o,1)),c.push({port:w,sab:y,role:"client"})}return{env:{WLLAMA_RPC_SERVERS:c.map(h=>`127.0.0.1:${h.port}`).join(",")},channels:c}})}testBackendOps(){return d(this,arguments,function*(e=[]){var r;if(!this.pathConfig.default)throw new _('"default" is missing from pathConfig',"load_error");if(!(yield Ie()))throw new _("Multi-threading is required to run backend ops tests, but it is not supported in the current environment.");let n=new me(this.getWorkerResources(),0,(r=this.config.suppressNativeLog)!=null?r:!1,this.logger());try{yield n.moduleInit([]);let s=yield n.wllamaStart();if(!s.success)throw new _(`Error while calling start function, result = ${s}`);let a=yield n.wllamaAction("test_backend_ops",{_name:"tbop_req",args:["test-backend-ops",...e]});return{retcode:a.retcode,success:a.success}}finally{yield n.wllamaExit()}})}_getDebugInfo(){return d(this,null,function*(){return this.checkModelLoaded(),yield this.proxy.wllamaDebug()})}jsonDecode(e){try{return JSON.parse(e)}catch{throw this.logger().error("Failed to parse JSON:",e),new _("Failed to parse model output","inference_error")}}replaceMedia(e,r){return e.map(n=>{if(n.type==="text")return n;if(!this.mediaMarker)throw new _("Media marker is undefined","inference_error");return r.push(n.data),{type:"text",text:this.mediaMarker}})}prepareMultimodalInput(e){let r=e.messages,n=[],s=[];for(let a of r)Array.isArray(a.content)?n.push(q(A({},a),{content:this.replaceMedia(a.content,s)})):n.push(a);return{params:q(A({},e),{messages:n}),files:s}}prepareEmbeddingInput(e){let r=[],n=o=>typeof o=="object"&&o!==null&&"type"in o&&(o.type==="text"||o.type==="image"),s=o=>Array.isArray(o)&&o.length>0&&o.every(n),a=o=>{if(o.some(i=>i.type==="text"&&typeof i.text!="string"))throw new _('Text input must contain a string in "text"',"inference_error");let c=this.replaceMedia(o,r).map(i=>i.text).join("");if(c.length===0)throw new _("Input content cannot be empty","inference_error");return c},l=e;if(s(e)?l=a(e):Array.isArray(e)&&e.length>0&&e.every(s)&&(l=e.map(a)),r.length>0&&!this.supportInputModality("image"))throw new _("Image input is not supported by the loaded model","inference_error");return{input:l,files:r}}cancelRequest(e){return d(this,null,function*(){try{yield this.proxy.wllamaAction("cancel",{_name:"cncl_req",req_id:e})}catch(r){this.logger().warn("Failed to cancel request",e,r)}})}getSpeechChunks(e,r){return Ae(this,null,function*(){let n=e,{speaker_ref:s,abortSignal:a}=n,l=Re(n,["speaker_ref","abortSignal"]);if(a?.aborted)throw new ee;if(this.proxy!==r)throw new _("The model of this speech stream is not loaded anymore","inference_error");let o=this.seed!==void 0?{seed:this.seed}:{},c=yield new J(r.wllamaAction("tts",{_name:"tts__req",data_json:JSON.stringify(A(A({},o),l)),files:s?[new Uint8Array(s)]:[]}));if(!c.success)throw new _(c.message||"Model failed to start speech generation","inference_error");let i=c.req_id,h=()=>d(this,null,function*(){this.proxy===r&&(yield this.cancelRequest(i))}),w=()=>{h()};a?.addEventListener("abort",w,{once:!0});let y=!1;try{for(;;){if(a?.aborted)throw new ee;let p=yield new J(r.wllamaAction("get_result",{_name:"gres_req",req_id:i}));if(a?.aborted)throw new ee;if(y=!p.has_more,p.data_json){let u=this.jsonDecode(p.data_json);if(p.is_error)throw new _(u.message||"Unknown speech error","inference_error");yield{audio:p.data_raw.slice().buffer,sample_rate:u.sample_rate,final:u.final}}if(y)return}}finally{a?.removeEventListener("abort",w),y||(yield new J(h()))}})}getSingleResult(e,r){return d(this,null,function*(){let n=!1;try{for(;;){let s=yield this.proxy.wllamaAction("get_result",{_name:"gres_req",req_id:e}),a=s.data_json;if(a&&a.length>0){if(s.is_error){let l=this.jsonDecode(a);throw new _(l.message||`Unknown ${r} error`,"inference_error")}return n=!0,this.jsonDecode(a)}if(!s.has_more){n=!0;break}}throw new _(`No ${r} result received`,"inference_error")}finally{n||(yield this.cancelRequest(e))}})}getResponse(e,r,n){return d(this,null,function*(){var s,a;let l=null,o=!1;try{for(;;){if((s=e.abortSignal)!=null&&s.aborted)throw new ee;let c=yield this.proxy.wllamaAction("get_result",{_name:"gres_req",req_id:n}),i=c.data_json;if(!i||i.length===0){if(c.has_more)continue;o=!0;break}if(i=="null")continue;let h=this.jsonDecode(i);if(l=h,c.is_error)throw this.logger().error("Model returned an error:",h),new _(h.message||"Unknown inference error","inference_error");if(r){Array.isArray(h)||(h=[h]);for(let w of h)(a=e.onData)==null||a.call(e,w),l=w}if(!c.has_more){o=!0;break}}}finally{o||(yield this.cancelRequest(n))}return l})}checkWasmVersion(e){return d(this,null,function*(){let r=s=>s?.split("-").pop();if(r(e)===r(fe))return;let n=`wasm file version (${e??"unknown"}) does not match the expected version (${fe})`;if(this.config.skipVersionCheck){this.logger().warn(n);return}throw yield this.exit(),new _(`${n}. Use the wasm file from the same release, or set skipVersionCheck to ignore this error`,"version_mismatch")})}getWorkerResources(){let e={wasmPath:Pe(this.pathConfig.default),compat:!1};return(he()?!ct():pn())&&(this.compat?(this.compat.wasm===He.wasm&&(this.logger().warn("Compatibility mode is activated, using resources from CDN. To use local resources, please refer to @wllama/wllama-compat package."),this.logger().warn("IMPORTANT: Performance will be significantly degraded in compatibility mode.")),e.wasmPath=Pe(this.compat.wasm),e.jsPath=this.compat.worker,e.compat=!0):this.logger().warn("Not using compat mode, the browser does not support JSPI or wasm relaxed SIMD: WebGPU and models over 4GB are disabled")),he()&&!le()&&this.logger().warn('This version of Firefox does not support JSPI, WebGPU and models over 4GB are disabled. Consider updating it, or enabling "javascript.options.wasm_js_promise_integration" in "about:config".'),e}};f(At,"RPC_NEEDS_ASYNC_READ","The model does not fit in one wasm instance (4GB): rpc workers need a browser with JSPI, or the compat build (see setCompat)");var In=At,Un=2,Ln=32,Dn=512,qn=4,On=.9,Wn=3e4,zn=[87,76,86,70],jn=1,Je=24,St=(t,e,r)=>{let n=Math.min(Math.max(Math.floor(t*e),qn),Math.floor(r));return Array.from({length:n},(s,a)=>a*t/n)},Et=(t,e)=>new Promise((r,n)=>{let s=()=>{clearTimeout(o),t.removeEventListener(e,a),t.removeEventListener("error",l)},a=()=>{s(),r()},l=()=>{var c;s();let i=((c=t.error)==null?void 0:c.message)||"unknown error";n(new _(`Cannot read video: ${i}`,"inference_error"))},o=setTimeout(()=>{s(),n(new _(`Timeout on video event: ${e}`,"inference_error"))},Wn);t.addEventListener(e,a),t.addEventListener("error",l)}),Ye=(t,e)=>{let r=Et(t,"seeked");return t.currentTime=e,r},$n=t=>new Promise((e,r)=>{t.toBlob(n=>n?e(n):r(new _("Cannot encode video frame","inference_error")),"image/jpeg",On)}),Rt=(t,e,r)=>d(void 0,null,function*(){var n,s,a;let l=(n=e.fps)!=null?n:Un,o=(s=e.maxFrames)!=null?s:Ln,c=(a=e.maxEdge)!=null?a:Dn;if(!(l>0)||!(o>=1)||!(c>=1))throw new _("fps, maxFrames and maxEdge must be positive","inference_error");if(typeof document>"u")throw new _("Video sampling needs the DOM, it cannot run in a web worker","inference_error");let i=document.createElement("video");i.muted=!0,i.playsInline=!0,i.preload="auto";let h=typeof t=="string";h&&(i.crossOrigin="anonymous");let w=h?t:URL.createObjectURL(t);try{let y=Et(i,"loadeddata");if(i.src=w,yield y,!i.videoWidth||!i.videoHeight)throw new _("File has no video track","inference_error");if(Number.isFinite(i.duration)||(yield Ye(i,Number.MAX_SAFE_INTEGER)),!Number.isFinite(i.duration)||i.duration<=0)throw new _("Cannot get video duration","inference_error");let p=Math.min(1,c/Math.max(i.videoWidth,i.videoHeight)),u=document.createElement("canvas");u.width=Math.max(1,Math.round(i.videoWidth*p)),u.height=Math.max(1,Math.round(i.videoHeight*p));let m=u.getContext("2d",{willReadFrequently:!0});if(!m)throw new _("Cannot create 2D canvas","inference_error");let v=i.duration,g=St(v,l,o);for(let b=0;b<g.length;b++)yield Ye(i,g[b]),m.clearRect(0,0,u.width,u.height),m.drawImage(i,0,0,u.width,u.height),yield r({ctx:m,time:g[b],index:b,count:g.length,fps:g.length/v})}finally{i.removeAttribute("src"),i.load(),h||URL.revokeObjectURL(w)}}),xt=(t,...e)=>d(void 0,[t,...e],function*(r,n={}){let s=[];return yield Rt(r,n,a=>d(void 0,[a],function*({ctx:l,time:o}){let c=yield $n(l.canvas);s.push({time:o,data:yield c.arrayBuffer()})})),s}),Gn=(t,...e)=>d(void 0,[t,...e],function*(r,n={}){let s=new Uint8Array(0);return yield Rt(r,n,({ctx:a,index:l,count:o,fps:c})=>{let{width:i,height:h}=a.canvas,w=i*h*3;if(l===0){s=new Uint8Array(Je+o*w),s.set(zn);let u=new DataView(s.buffer);u.setUint32(4,jn,!0),u.setUint32(8,i,!0),u.setUint32(12,h,!0),u.setUint32(16,o,!0),u.setFloat32(20,c,!0)}let y=a.getImageData(0,0,i,h).data,p=Je+l*w;for(let u=0;u<y.length;u+=4)s[p++]=y[u],s[p++]=y[u+1],s[p++]=y[u+2]}),s.buffer}),Bn=(t,...e)=>d(void 0,[t,...e],function*(r,n={}){return(yield xt(r,n)).flatMap(({time:a,data:l})=>[{type:"text",text:`<${a.toFixed(1)} seconds>`},{type:"image",data:l}])});return Ut(Hn);})();
