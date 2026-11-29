import { supabase, isConfigured } from "./config.js";
const msg = document.getElementById("authMessage");
const say = (text, ok=false) => { if(msg){msg.textContent=text;msg.style.color=ok?"#16865e":"#c13d58";} };
if (!isConfigured) say("Primero configura la URL y la clave pública de Supabase en js/config.js.");
const loginForm = document.getElementById("loginForm");
if (loginForm) loginForm.addEventListener("submit", async e => {
  e.preventDefault(); if(!isConfigured) return;
  const email=document.getElementById("email").value.trim();
  const password=document.getElementById("password").value;
  const {error}=await supabase.auth.signInWithPassword({email,password});
  if(error) return say(error.message);
  location.href="index.html";
});
const registerForm = document.getElementById("registerForm");
if (registerForm) registerForm.addEventListener("submit", async e => {
  e.preventDefault(); if(!isConfigured) return;
  const display_name=document.getElementById("displayName").value.trim();
  const email=document.getElementById("email").value.trim();
  const password=document.getElementById("password").value;
  const {data,error}=await supabase.auth.signUp({email,password,options:{data:{display_name}}});
  if(error) return say(error.message);
  if(data.session) location.href="index.html";
  else say("Cuenta creada. Revisa tu correo para confirmar el registro y luego inicia sesión.",true);
});
