// Pure, testable currency and ledger calculations. Amounts remain integers.
export const currencies=['INR','USD','EUR','GBP','CAD','AUD','SGD','CHF','AED','JPY','CNY','HKD'];
export const digits=c=>new Intl.NumberFormat('en',{style:'currency',currency:c}).resolvedOptions().maximumFractionDigits;
export const minor=(text,c)=>{
  const d=digits(c), pattern=d?new RegExp(`^\\d+(?:\\.\\d{1,${d}})?$`):/^\d+$/;
  if(!pattern.test(String(text)))throw Error('Enter a positive amount with valid decimal places.');
  const [whole,frac='']=String(text).split('.');
  const n=Number(whole)*10**d+Number(frac.padEnd(d,'0'));
  if(!Number.isSafeInteger(n)||n<=0||n>100_000_000_000)throw Error('Amount outside supported range.');return n;
};
export const major=(n,c)=>(n/10**digits(c)).toFixed(digits(c));
export const money=(n,c)=>new Intl.NumberFormat(undefined,{style:'currency',currency:c}).format(n/10**digits(c));
export const newFinance=()=>({currency:'INR',categories:[],entries:[],budgets:[]});
export function ledgerSummary(f,month){
  const entries=f.entries.filter(e=>e.date.startsWith(month+'-'));
  const income=entries.filter(e=>e.kind==='income').reduce((a,e)=>a+e.amount,0);
  const expense=entries.filter(e=>e.kind==='expense').reduce((a,e)=>a+e.amount,0);
  const categories=f.categories.filter(c=>c.kind==='expense').map(c=>({id:c.id,name:c.name,spent:entries.filter(e=>e.category===c.id).reduce((a,e)=>a+e.amount,0),budget:f.budgets.find(b=>b.month===month&&b.category===c.id)?.amount??0})).sort((a,b)=>b.spent-a.spent);
  return {income,expense,net:income-expense,rate:income?(income-expense)/income*100:null,entries,categories};
}
export const shiftMonth=(month,n)=>{const [y,m]=month.split('-').map(Number);const dt=new Date(Date.UTC(y,m-1+n,1));return dt.toISOString().slice(0,7)};
