const link=document.getElementById('carnet');
const url=new URL('./famille/',location.href);
if(/^#[a-f0-9]{48}$/.test(location.hash))url.hash=location.hash;
link.href=url.href;
if(url.hash)location.replace(url.href);
