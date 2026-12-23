export function threshold(value='80'){
 if(!/^(?:100(?:\.0)?|[0-9]{1,2}(?:\.\d)?)$/.test(value)||Number(value)<=0)throw Error('invalid threshold')
 return Number(value)
}
export const rate=(score,total=3)=>Math.round(score*1000/total)/10
export const passed=(score,limit=100,total=3)=>rate(score,total)>=limit
