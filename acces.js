const invitation = window.location.hash.slice(1);
if (/^[a-f0-9]{48}$/.test(invitation)) {
  const button = document.querySelector('#carnet');
  const destination = new URL('/acces', button.href);
  destination.hash = invitation;
  button.href = destination.href;
}
