"""Finance domain validation. All amounts are integers in currency minor units."""
from datetime import date
from typing import Literal, Annotated
from pydantic import BaseModel, Field, ConfigDict, model_validator

Amount=Annotated[int,Field(strict=True,ge=1,le=100_000_000_000)]
ID=Annotated[str,Field(min_length=1,max_length=100)]
Name=Annotated[str,Field(min_length=1,max_length=100)]
Kind=Literal['income','expense']
class Model(BaseModel):
    model_config=ConfigDict(extra='forbid')
class Category(Model):
    id:ID
    name:Name
    kind:Kind
class Entry(Model):
    id:ID
    date:date
    kind:Kind
    category:ID
    amount:Amount
    note:str=Field(default='',max_length=500)
class Budget(Model):
    id:ID
    month:str=Field(pattern=r'^\d{4}-(0[1-9]|1[0-2])$')
    category:ID
    amount:Amount
class Finance(Model):
    currency:Literal['INR','USD','EUR','GBP','CAD','AUD','SGD','CHF','AED','JPY','CNY','HKD']='INR'
    categories:list[Category]=Field(default_factory=list,max_length=200)
    entries:list[Entry]=Field(default_factory=list,max_length=10000)
    budgets:list[Budget]=Field(default_factory=list,max_length=2000)
    @model_validator(mode='after')
    def integrity(self):
        cats={x.id:x for x in self.categories}
        if len(cats)!=len(self.categories) or len({(x.kind,x.name.strip().casefold()) for x in self.categories})!=len(self.categories): raise ValueError('Duplicate category')
        if any(not x.name.strip() for x in self.categories): raise ValueError('Empty category')
        for items in (self.entries,self.budgets):
            if len({x.id for x in items})!=len(items): raise ValueError('Duplicate ID')
        if any(x.category not in cats or cats[x.category].kind!=x.kind for x in self.entries): raise ValueError('Invalid category')
        if any(x.category not in cats or cats[x.category].kind!='expense' for x in self.budgets): raise ValueError('Invalid budget category')
        if len({(x.month,x.category) for x in self.budgets})!=len(self.budgets): raise ValueError('Duplicate budget')
        return self
