import {supabase,isConfigured} from "./config.js";
const msg=document.getElementById("profileMessage");
const say=t=>{msg.textContent=t;};
async function init(){
 if(!isConfigured){say("Configura Supabase en js/config.js.");return;}
 const {data:{session}}=await supabase.auth.getSession();if(!session){location.href="login.html";return;}
 const {data:p,error}=await supabase.from("profiles").select("*").eq("id",session.user.id).maybeSingle();
 if(error){say(error.message);return;}
 document.getElementById("profileName").textContent=p?.display_name||"Mi perfil";
 document.getElementById("profileEmail").textContent=session.user.email||"";
 document.getElementById("profileAvatar").textContent=(p?.display_name||"?").slice(0,1).toUpperCase();
 document.getElementById("editName").value=p?.display_name||"";
 document.getElementById("city").value=p?.city||"";
 document.getElementById("bio").value=p?.bio||"";
 document.getElementById("profileForm").addEventListener("submit",async e=>{
  e.preventDefault();
  const update={id:session.user.id,display_name:document.getElementById("editName").value.trim(),city:document.getElementById("city").value.trim(),bio:document.getElementById("bio").value.trim(),updated_at:new Date().toISOString()};
  const {error}=await supabase.from("profiles").upsert(update);
  if(error) say(error.message);else{say("Perfil actualizado correctamente.");document.getElementById("profileName").textContent=update.display_name;}
 });
}
init();
