import os
import json,re,sys
src=os.path.expanduser(os.environ.get("LITMUS_ANALYSIS_FILE", "~/ai-detector-eval/results/analysis-final.txt"))
L=open(src).read().split("\n")
out={"source":"ai-detector-eval/results/analysis-final.txt"}
m=re.match(r"human texts (\d+), AI texts (\d+), AI models (\d+)",L[0]);out["counts"]={"human":int(m[1]),"ai":int(m[2]),"models":int(m[3])}
def num(x): return None if x=="-" else float(x)
# summary table
det=[];i=2
while L[i].strip():
    i+=1
    break
i=3
rows=[]
while L[i].strip():
    l=L[i]; a,b,w=l.split("|"); b=b+" "+w
    parts=re.split(r"\s{2,}",a.strip()); name=parts[0]; nums=parts[1].split() if len(parts)==2 else None
    # name may be followed by single space numbers
    mm=re.match(r"(.+?)\s+(\d+)\s+(\d+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s+([\d.]+)\s*$",a.rstrip())
    bb=re.match(r"\s*(\S+)\s+(\S+)\s+(\S+)\s*$",b)
    rows.append(dict(name=mm[1].strip(),nH=int(mm[2]),nAI=int(mm[3]),auroc=float(mm[4]),tpr1=float(mm[5]),tpr5=float(mm[6]),mauroc=float(mm[7]),defFpr=num(bb[1]),defTpr=num(bb[2]),weakest=bb[3]))
    i+=1
out["detectors"]=rows
dkeys=["desklib","vanguard","superanno","fakespot","e5_small_","radar","roberta_o","zippy","bino_qwen","fdg_qwen","ll_qwen","logrank_q"]
names=["Desklib v1.01","Vanguard","SuperAnnotate","Fakespot RoBERTa","e5-small LoRA","RADAR","OpenAI RoBERTa (2019)","ZipPy (compression)","Binoculars (Qwen2.5)","Fast-DetectGPT (Qwen2.5)","Likelihood (Qwen2.5)","Log-rank (Qwen2.5)"]
out["columns"]=dict(zip(dkeys,names))
def block(title,stop_blank=True):
    j=next(k for k,l in enumerate(L) if l.startswith(title))
    j+=1
    if L[j].startswith("model") or L[j].startswith("text type"): j+=1
    res={}
    while j<len(L) and L[j].strip():
        p=L[j].split(); res[p[0]]=[num(x) for x in p[1:1+12]]; j+=1
    return res
out["tprByModel"]=block("TPR at 1% FPR by AI model")
out["fprByTypeStrict"]=block("False alarms on human text by text type, at the pooled")
out["fprByTypeDefault"]=block("False alarms on human text by text type, at the default")
out["tprByStyle"]=block("TPR at 1% FPR by prompt style")
out["order"]=dkeys
json.dump(out,open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "..", "..", "..", "web", "lib", "site-pages", "research-data.json"),"w"),indent=1)
print(len(rows),len(out["tprByModel"]),len(out["fprByTypeStrict"]),out["tprByStyle"]["rewrite"][:3], rows[0])
