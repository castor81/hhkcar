try{document.documentElement.dataset.theme=localStorage.getItem('hhkcar.theme')||(matchMedia('(prefers-color-scheme: light)').matches?'light':'dark')}catch(e){}
