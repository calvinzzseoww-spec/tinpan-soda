// Runs before the home page draws: anyone who hasn't signed up or picked guest goes to /signup first.
if (!localStorage.getItem('tinpan-account')) location.replace('/signup' + (location.hash === '#crate' ? '?next=crate' : ''));
