export async function api(path,method='GET',body){
  const response=await fetch('/api'+path,{method,credentials:'same-origin',headers:{'Content-Type':'application/json','X-Aevor-Request':'1'},...(body===undefined?{}:{body:JSON.stringify(body)})});
  const result=await response.json().catch(()=>({detail:'Unexpected server response'}));
  if(!response.ok){const e=new Error(typeof result.detail==='string'?result.detail:'Check your entries and try again.');e.status=response.status;throw e;}
  return result;
}
