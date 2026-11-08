// Read-only generation against the configured database; files stay in the OS temp directory.
require('dotenv').config({quiet:true});
const fs=require('node:fs');
const os=require('node:os');
const path=require('node:path');
const {finished}=require('node:stream/promises');
const pool=require('../src/config/db');
async function main(){
  const destination=path.join(os.tmpdir(),`yakugest-integral-${process.argv[2] || 'check'}.pdf`);
  const response=fs.createWriteStream(destination);
  response.setHeader=()=>{};
  const done=finished(response);
  await require('../src/controllers/comprehensiveReportController').getComprehensivePdf(
    {query:process.argv[2]==='current'?{}:{startDate:'2026-01-01',endDate:'2026-12-31'}},response,error=>response.destroy(error));
  await done;
  console.log(destination);
}
main().catch(error=>{console.error(error);process.exitCode=1;}).finally(()=>pool.end());
