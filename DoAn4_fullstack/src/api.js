import { ref } from 'vue'
export const apiBase=(import.meta.env.VITE_API_URL ?? '/api').replace(/\/$/, '')
export const apiOrigin=apiBase.startsWith('http')?new URL(apiBase).origin:''
export const pendingRequests=ref(0)
export function getToken(){return localStorage.getItem('doan4_token')||''}
export function setToken(value){if(value)localStorage.setItem('doan4_token',value);else localStorage.removeItem('doan4_token')}
export async function api(path,{method='GET',body,silent=false}={}){
 if(!silent)pendingRequests.value++
 try{
  const response=await fetch(`${apiBase}${path}`,{method,headers:{...(body?{'Content-Type':'application/json'}:{}),...(getToken()?{Authorization:`Bearer ${getToken()}`}:{})},...(body?{body:JSON.stringify(body)}:{})})
  let data;try{data=await response.json()}catch{throw new Error(`Server trả về dữ liệu không hợp lệ (${response.status})`)}
  if(!response.ok)throw new Error(data.error||`Lỗi HTTP ${response.status}`)
  return data
 }finally{if(!silent)pendingRequests.value=Math.max(0,pendingRequests.value-1)}
}
