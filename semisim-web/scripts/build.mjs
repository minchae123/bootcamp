import {cp,mkdir,rm} from 'node:fs/promises';
await rm('dist',{recursive:true,force:true});await mkdir('dist');
for(const file of ['index.html','style.css','app.js','process-motion.js','model.js','db.js','assets','guides'])await cp(file,'dist/'+file,{recursive:true});
console.log('Static deploy output: dist/');
