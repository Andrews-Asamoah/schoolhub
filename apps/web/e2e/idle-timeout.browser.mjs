import assert from 'node:assert/strict';
import {dirname,resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {chromium}=await import(pathToFileURL(resolve(dirname(process.env.PLAYWRIGHT_PACKAGE_ENTRY),'index.mjs')).href);
const browser=await chromium.launch({headless:true}),base=process.env.SCHOOLHUB_WEB_URL??'http://127.0.0.1:5173';
try{
 const page=await browser.newPage({viewport:{width:390,height:844}}),writes=[],errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.clock.install();
 let signedIn=true;
 await page.route('**/api/**',route=>{const req=route.request(),path=new URL(req.url()).pathname;
  if(req.method()==='POST')writes.push(path);
  if(path.endsWith('/sign-out')){signedIn=false;return route.fulfill({json:{success:true}});}
  if(path.includes('get-session'))return route.fulfill({json:signedIn?{user:{id:'u',name:'U',email:'u@example.test',role:'superAdmin',twoFactorEnabled:true,mustChangePassword:false},session:{id:'s1',userId:'u',expiresAt:'2100-01-01T00:00:00.000Z'}}:null});
  return route.fulfill({json:[]});
 });
 const dialog=page.getByRole('alertdialog');
 await page.goto(base+'/admin/security');
 await page.waitForFunction(()=>localStorage.getItem('schoolhub-idle'));
 await page.clock.fastForward('14:35');
 await dialog.getByRole('heading',{name:'Are you still there?'}).waitFor();
 await dialog.getByRole('button',{name:'Stay signed in'}).click();
 await dialog.waitFor({state:'detached'});
 assert(writes.includes('/api/session/activity'));assert(signedIn);
 await page.clock.fastForward('14:35');
 await dialog.waitFor();
 await page.clock.fastForward('00:40');
 await page.waitForURL(url=>url.pathname==='/login');
 await page.getByText('You were signed out after 15 minutes of inactivity.').waitFor();
 assert.equal(signedIn,false);assert.deepEqual(errors,[]);
 console.log('Idle timeout browser checks passed: warning, extend and automatic sign-out.');
}finally{await browser.close();}
