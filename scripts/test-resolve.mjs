import {registerHooks} from 'node:module';
registerHooks({resolve(s,c,n){try{return n(s,c)}catch(e){if(s.startsWith('.')){try{return n(s+'.ts',c)}catch{return n(s+'/index.ts',c)}}throw e}}})